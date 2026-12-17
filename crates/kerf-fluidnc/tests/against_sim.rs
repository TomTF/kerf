//! Client against the simulator: the same path the app uses with the real controller.

use kerf_fluidnc::client::Event;
use kerf_fluidnc::{Connection, MachineState, Message, Realtime};
use std::time::Duration;
use tokio::sync::broadcast::Receiver;
use tokio::time::timeout;

async fn wait_for(rx: &mut Receiver<Event>, pred: impl Fn(&Event) -> bool) -> Event {
    timeout(Duration::from_secs(5), async {
        loop {
            let ev = rx.recv().await.expect("event stream open");
            if pred(&ev) {
                return ev;
            }
        }
    })
    .await
    .expect("expected event within 5 s")
}

fn state_is(ev: &Event, s: MachineState) -> bool {
    matches!(ev, Event::Message(Message::Status(st)) if st.state == s)
}

#[tokio::test]
async fn unlock_jog_and_reset() {
    let sim = kerf_sim::Simulator::start(([127, 0, 0, 1], 0).into())
        .await
        .unwrap();
    let conn = Connection::connect(&sim.ws_url(), Duration::from_millis(20))
        .await
        .unwrap();
    let mut rx = conn.subscribe();

    wait_for(&mut rx, |e| state_is(e, MachineState::Alarm)).await;
    conn.send_line("$X").await.unwrap();
    wait_for(&mut rx, |e| state_is(e, MachineState::Idle)).await;

    conn.send_line("$J=G91 X25 F6000").await.unwrap();
    wait_for(&mut rx, |e| state_is(e, MachineState::Jog)).await;
    let ev = wait_for(&mut rx, |e| state_is(e, MachineState::Idle)).await;
    let Event::Message(Message::Status(st)) = ev else {
        unreachable!()
    };
    assert!((st.mpos.unwrap().x - 25.0).abs() < 1e-6);
    assert!(
        st.wpos.is_some(),
        "WPos is derived from the WCO the simulator sends"
    );

    conn.send_line("G1 X300 F600").await.unwrap();
    wait_for(&mut rx, |e| state_is(e, MachineState::Run)).await;
    conn.realtime(Realtime::Reset).unwrap();
    wait_for(&mut rx, |e| matches!(e, Event::Message(Message::Alarm(3)))).await;
}

#[tokio::test]
async fn reports_disconnect() {
    let sim = kerf_sim::Simulator::start(([127, 0, 0, 1], 0).into())
        .await
        .unwrap();
    let conn = Connection::connect(&sim.ws_url(), Duration::from_millis(20))
        .await
        .unwrap();
    let mut rx = conn.subscribe();
    wait_for(&mut rx, |e| matches!(e, Event::Message(Message::Status(_)))).await;
    drop(sim);
    let mut closed = conn.closed();
    tokio::time::timeout(Duration::from_secs(5), closed.wait_for(Option::is_some))
        .await
        .expect("no disconnect within 5 s")
        .unwrap();
    assert!(!conn.is_open());
}

mod job {
    use super::*;
    use kerf_fluidnc::job::{JobEnd, run_sd, stream};
    use tokio::sync::watch;

    async fn unlocked() -> (kerf_sim::Simulator, Connection) {
        let sim = kerf_sim::Simulator::start(([127, 0, 0, 1], 0).into())
            .await
            .unwrap();
        let conn = Connection::connect(&sim.ws_url(), Duration::from_millis(20))
            .await
            .unwrap();
        let mut rx = conn.subscribe();
        conn.send_line("$X").await.unwrap();
        wait_for(&mut rx, |e| matches!(e, Event::Message(Message::Ok))).await;
        (sim, conn)
    }

    fn lines(text: &str) -> Vec<String> {
        text.lines().map(str::to_owned).collect()
    }

    #[tokio::test]
    async fn streams_until_idle() {
        let (_sim, conn) = unlocked().await;
        let (_tx, cancel) = watch::channel(false);
        let mut acked = Vec::new();
        let job = lines(
            "G90 G21\nG0 X20 Y20\nG38.2 Z-90 F3000\nG10 L20 P1 Z0\nM3 S1000\nG1 X40 F6000\nM5\nG0 Z0",
        );
        let end = timeout(
            Duration::from_secs(10),
            stream(&conn, &job, cancel, |p| acked.push(p.acked)),
        )
        .await
        .expect("job within 10 s");
        assert_eq!(end, JobEnd::Done);
        assert_eq!(acked, (1..=job.len()).collect::<Vec<_>>());
    }

    #[tokio::test]
    async fn rejected_line_stops_and_resets() {
        let (_sim, conn) = unlocked().await;
        let mut rx = conn.subscribe();
        let (_tx, cancel) = watch::channel(false);
        let job = lines("G0 X10\nG1 X20\nG0 X30");
        let end = stream(&conn, &job, cancel, |_| {}).await;
        assert_eq!(end, JobEnd::Rejected { index: 1, code: 22 }); // G1 without feed rate
        wait_for(&mut rx, |e| matches!(e, Event::Message(Message::Alarm(3)))).await;
    }

    #[tokio::test]
    async fn cancel_stops_sending() {
        let (_sim, conn) = unlocked().await;
        let (tx, cancel) = watch::channel(false);
        let job = lines("G0 X500\nG0 X10");
        let handle = async {
            stream(&conn, &job, cancel, |_| {
                let _ = tx.send(true);
            })
            .await
        };
        assert_eq!(handle.await, JobEnd::Cancelled);
    }

    #[tokio::test]
    async fn sd_job_runs_to_the_end_and_reports_lines() {
        let (sim, conn) = unlocked().await;
        let host = kerf_fluidnc::http::http_host(&sim.ws_url()).unwrap();
        let lines: Vec<String> = ["G90 G21", "G1 X30 F6000", "G1 Y30", "G1 X0"]
            .map(String::from)
            .into();
        let (_tx, cancel) = watch::channel(false);
        let mut last = 0;
        let end = run_sd(&conn, &host, &lines, cancel, |p| last = p.acked).await;
        assert_eq!(end, JobEnd::Done);
        assert_eq!(last, 4);
    }

    #[tokio::test]
    async fn sd_job_error_resets_the_moves_already_queued() {
        let (sim, conn) = unlocked().await;
        let host = kerf_fluidnc::http::http_host(&sim.ws_url()).unwrap();
        let lines: Vec<String> = ["G1 X400 F3000", "G1 Y10 F0"].map(String::from).into();
        let (_tx, cancel) = watch::channel(false);
        let mut rx = conn.subscribe();
        let end = run_sd(&conn, &host, &lines, cancel, |_| {}).await;
        assert!(matches!(end, JobEnd::Rejected { code: 22, .. }), "{end:?}");
        // The first move was still running: the reset stops it (alarm 3, like FluidNC).
        wait_for(&mut rx, |e| state_is(e, MachineState::Alarm)).await;
    }

    #[tokio::test]
    async fn sd_job_cancel_resets() {
        let (sim, conn) = unlocked().await;
        let host = kerf_fluidnc::http::http_host(&sim.ws_url()).unwrap();
        let lines: Vec<String> = ["G1 X900 F3000"].map(String::from).into();
        let (tx, cancel) = watch::channel(false);
        let mut rx = conn.subscribe();
        let job = run_sd(&conn, &host, &lines, cancel, |_| {});
        let stop = async {
            wait_for(
                &mut rx,
                |e| matches!(e, Event::Message(Message::Status(st)) if st.sd.is_some()),
            )
            .await;
            tx.send(true).unwrap();
        };
        let (end, ()) = tokio::join!(job, stop);
        assert_eq!(end, JobEnd::Cancelled);
        wait_for(&mut rx, |e| state_is(e, MachineState::Alarm)).await;
    }
}

#[tokio::test]
async fn upload_to_sd_and_run_from_there() {
    use kerf_fluidnc::http;
    let sim = kerf_sim::Simulator::start(([127, 0, 0, 1], 0).into())
        .await
        .unwrap();
    let host = http::http_host(&sim.ws_url()).unwrap();

    let dev = http::identify(&host, Duration::from_secs(2))
        .await
        .expect("simulator answers [ESP800]");
    assert_eq!(dev.url, sim.ws_url());
    assert!(http::sd_ready(&host).await.unwrap());

    let job = "G90 G21\nG1 X20 F6000 (Kante)\nM30\n";
    http::upload_sd(&host, "kerf-job.nc", job.as_bytes())
        .await
        .unwrap();
    assert!(
        http::command(&host, "$SD/List")
            .await
            .unwrap()
            .contains("kerf-job.nc")
    );

    let conn = Connection::connect(&sim.ws_url(), Duration::from_millis(20))
        .await
        .unwrap();
    let mut rx = conn.subscribe();
    conn.send_line("$X").await.unwrap();
    wait_for(&mut rx, |e| state_is(e, MachineState::Idle)).await;
    conn.send_line("$SD/Run=/kerf-job.nc").await.unwrap();
    wait_for(
        &mut rx,
        |e| matches!(e, Event::Message(Message::Status(st)) if st.sd.is_some()),
    )
    .await;
    wait_for(&mut rx, |e| {
        matches!(e, Event::Message(Message::Status(st))
            if st.sd.is_none() && st.state == MachineState::Idle && st.mpos.is_some_and(|p| (p.x - 20.0).abs() < 1e-6))
    })
    .await;
}
