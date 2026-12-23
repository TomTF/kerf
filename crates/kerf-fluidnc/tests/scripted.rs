//! Client and job against a controller whose every answer the test writes: the failures the
//! simulator does not make on its own.

use kerf_fluidnc::job::{JobEnd, run_sd, stream};
use kerf_fluidnc::{Connection, Realtime};
use kerf_sim::scripted::Scripted;
use std::time::Duration;
use tokio::sync::watch;
use tokio::time::timeout;

const RESET: &str = "\u{18}";
const IDLE: &str = "<Idle|MPos:0.000,0.000,0.000|FS:0,0>";

async fn connected() -> (Scripted, Connection) {
    let ctl = Scripted::start().await.unwrap();
    let conn = Connection::connect(&ctl.ws_url(), Duration::from_millis(20))
        .await
        .unwrap();
    (ctl, conn)
}

fn lines(text: &str) -> Vec<String> {
    text.lines().map(str::to_owned).collect()
}

/// A stop never waits behind G-code: lines still queued in the client go out after the reset.
#[tokio::test]
async fn reset_overtakes_queued_lines() {
    let (mut ctl, conn) = connected().await;
    // The test runtime has one thread: the connection's task cannot send before the next await.
    for i in 0..60 {
        conn.send_line(&format!("G1 X{i} F100")).await.unwrap();
    }
    conn.realtime(Realtime::Reset).unwrap();
    let first = loop {
        let f = ctl.frame().await.expect("frames");
        if f != b"?" {
            break f;
        }
    };
    assert_eq!(first, [0x18]);
    let rest = ctl.lines_for(Duration::from_millis(500)).await;
    assert_eq!(rest.len(), 60, "{rest:?}");
    assert_eq!(rest[0], "G1 X0 F100");
}

/// Wi-Fi gone without a TCP close: the silence ends the connection.
#[tokio::test]
async fn silent_link_is_detected() {
    let (_ctl, conn) = connected().await;
    let mut closed = conn.closed();
    let reason = timeout(Duration::from_secs(3), closed.wait_for(Option::is_some))
        .await
        .expect("closed within 3 s")
        .unwrap()
        .clone();
    assert_eq!(reason.as_deref(), Some("keine Antwort seit 2 s"));
    assert!(!conn.is_open());
}

#[tokio::test]
async fn job_on_a_silent_link_is_lost() {
    let (_ctl, conn) = connected().await;
    let (_tx, cancel) = watch::channel(false);
    let end = timeout(
        Duration::from_secs(4),
        stream(&conn, &lines("G1 X10 F100"), false, cancel, |_| {}),
    )
    .await
    .expect("no hang");
    assert_eq!(
        end,
        JobEnd::Lost {
            reason: "keine Antwort seit 2 s".into()
        }
    );
}

/// The alarm state in a report, without an `ALARM:` line, ends the job; nothing more is sent.
#[tokio::test]
async fn alarm_status_ends_the_job() {
    let (mut ctl, conn) = connected().await;
    let (_tx, cancel) = watch::channel(false);
    let job = lines("G0 X1\nG0 X2");
    let script = async {
        assert_eq!(ctl.line().await.unwrap(), "G0 X1");
        ctl.send_line("<Alarm|MPos:0.000,0.000,0.000|FS:0,0>");
    };
    let (end, ()) = tokio::join!(stream(&conn, &job, false, cancel, |_| {}), script);
    assert_eq!(end, JobEnd::Alarm { code: 0 });
    assert!(ctl.lines_for(Duration::from_millis(300)).await.is_empty());
}

/// FluidNC with `verbose_errors` may answer with text instead of the number.
#[tokio::test]
async fn error_as_text_rejects_the_line() {
    let (mut ctl, conn) = connected().await;
    let (_tx, cancel) = watch::channel(false);
    let job = lines("G1 X1\nG0 X2");
    let script = async {
        assert_eq!(ctl.line().await.unwrap(), "G1 X1");
        ctl.send_line("error: Undefined feed rate");
    };
    let (end, ()) = tokio::join!(stream(&conn, &job, false, cancel, |_| {}), script);
    assert_eq!(end, JobEnd::Rejected { index: 0, code: 0 });
    assert_eq!(ctl.lines_for(Duration::from_millis(300)).await, [RESET]);
}

/// An answer that is not understood: the controller idles, the job does not wait forever.
#[tokio::test]
async fn lost_answer_ends_the_job() {
    let (mut ctl, conn) = connected().await;
    let (_tx, cancel) = watch::channel(false);
    let job = lines("G0 X1\nG0 X2");
    let (done, mut ended) = watch::channel(false);
    let run = async {
        let end = stream(&conn, &job, false, cancel, |_| {}).await;
        let _ = done.send(true);
        end
    };
    let script = async {
        assert_eq!(ctl.line().await.unwrap(), "G0 X1");
        ctl.send_line("huh");
        // Reports keep the link alive.
        while !*ended.borrow() {
            ctl.send_line(IDLE);
            let _ = timeout(Duration::from_millis(100), ended.changed()).await;
        }
    };
    let (end, ()) = timeout(Duration::from_secs(8), async { tokio::join!(run, script) })
        .await
        .expect("job ends");
    let JobEnd::Lost { reason } = end else {
        panic!("{end:?}")
    };
    assert!(reason.contains("Zeile 1 nicht bestätigt"), "{reason}");
    let sent = ctl.lines_for(Duration::from_millis(300)).await;
    assert_eq!(sent, [RESET], "reset, and line 2 never sent");
}

/// Cancel resets twice: the second reset catches a line that sat behind the first.
#[tokio::test]
async fn cancel_resets_twice_and_sends_no_more_lines() {
    let (mut ctl, conn) = connected().await;
    let (tx, cancel) = watch::channel(false);
    let job = lines("G1 X1 F100\nG1 X2 F100");
    let script = async {
        assert_eq!(ctl.line().await.unwrap(), "G1 X1 F100");
        tx.send(true).unwrap();
    };
    let (end, ()) = tokio::join!(stream(&conn, &job, false, cancel, |_| {}), script);
    assert_eq!(end, JobEnd::Cancelled);
    assert_eq!(
        ctl.lines_for(Duration::from_millis(400)).await,
        [RESET, RESET]
    );
}

/// `$SD/Run` without an answer: the job gives up after 5 s and resets, in case the file runs.
#[tokio::test]
async fn sd_start_without_answer_is_lost() {
    let sim = kerf_sim::Simulator::start(([127, 0, 0, 1], 0).into())
        .await
        .unwrap();
    let host = kerf_fluidnc::http::http_host(&sim.ws_url()).unwrap();
    let (mut ctl, conn) = connected().await;
    let (_tx, cancel) = watch::channel(false);
    let (done, mut ended) = watch::channel(false);
    let run = async {
        let end = run_sd(&conn, &host, &lines("G1 X10 F100"), cancel, |_| {}).await;
        let _ = done.send(true);
        end
    };
    let script = async {
        assert_eq!(ctl.line().await.unwrap(), "$SD/Run=/kerf-job.nc");
        while !*ended.borrow() {
            ctl.send_line(IDLE);
            let _ = timeout(Duration::from_millis(100), ended.changed()).await;
        }
    };
    let (end, ()) = timeout(Duration::from_secs(8), async { tokio::join!(run, script) })
        .await
        .expect("job ends");
    assert_eq!(
        end,
        JobEnd::Lost {
            reason: "Steuerung hat den Start von der SD-Karte nicht bestätigt".into()
        }
    );
    assert!(
        ctl.lines_for(Duration::from_millis(300))
            .await
            .contains(&RESET.to_owned())
    );
}
