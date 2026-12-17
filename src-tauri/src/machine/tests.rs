//! The session logic against the simulator (and a scripted controller), without a window.

use super::*;
use kerf_sim::machine::State as SimState;
use kerf_sim::scripted::Scripted;
use serde_json::Value;

/// Records what would go to the window.
#[derive(Default)]
struct Recorder {
    machine: Mutex<Vec<(u64, Value)>>,
    jobs: Mutex<Vec<(u64, Value)>>,
}

impl Events for Recorder {
    fn machine(&self, session: u64, event: Forwarded<'_>) {
        let v = serde_json::to_value(&event).unwrap();
        self.machine.lock().unwrap().push((session, v));
    }

    fn job(&self, session: u64, event: JobEvent) {
        let v = serde_json::to_value(&event).unwrap();
        self.jobs.lock().unwrap().push((session, v));
    }
}

impl Recorder {
    fn job_end(&self) -> Option<Value> {
        let jobs = self.jobs.lock().unwrap();
        jobs.iter()
            .find(|(_, v)| v["type"] == "end")
            .map(|(_, v)| v["value"].clone())
    }

    /// A status report with an `SD:` field arrived.
    fn saw_sd(&self) -> bool {
        let events = self.machine.lock().unwrap();
        events
            .iter()
            .any(|(_, v)| v["value"]["type"] == "status" && v["value"]["value"]["sd"].is_object())
    }
}

async fn sim() -> Simulator {
    Simulator::start(([127, 0, 0, 1], 0).into()).await.unwrap()
}

/// Connected to `url` and unlocked.
async fn connected(url: &str) -> (MachineState, Arc<Recorder>) {
    let state = MachineState::default();
    let rec = Arc::new(Recorder::default());
    state
        .connect(
            rec.clone(),
            Target::Controller {
                url: url.to_owned(),
            },
        )
        .await
        .unwrap();
    state.send("$X").await.unwrap();
    (state, rec)
}

/// Waits up to 5 s for `cond`.
async fn until(what: &str, cond: impl Fn() -> bool) {
    for _ in 0..500 {
        if cond() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("not within 5 s: {what}");
}

/// A second client that watches the controller.
async fn observer(url: &str) -> (Connection, tokio::sync::broadcast::Receiver<Event>) {
    let conn = Connection::connect(url, Duration::from_millis(20))
        .await
        .unwrap();
    let rx = conn.subscribe();
    (conn, rx)
}

async fn alarm_seen(
    rx: &mut tokio::sync::broadcast::Receiver<Event>,
    within: Duration,
) -> Option<u16> {
    tokio::time::timeout(within, async {
        loop {
            if let Ok(Event::Message(Message::Alarm(code))) = rx.recv().await {
                return code;
            }
        }
    })
    .await
    .ok()
}

fn lines(text: &str) -> Vec<String> {
    text.lines().map(str::to_owned).collect()
}

async fn cutting(sim: &Simulator) -> (MachineState, Arc<Recorder>) {
    let (state, rec) = connected(&sim.ws_url()).await;
    state
        .job_start(rec.clone(), lines("M3\nG1 X900 F600"), false)
        .unwrap();
    until("cutting", || {
        let m = sim.machine();
        m.state == SimState::Run && m.torch
    })
    .await;
    (state, rec)
}

#[tokio::test]
async fn disconnect_during_a_job_resets() {
    let sim = sim().await;
    let (state, _rec) = cutting(&sim).await;
    let (_watch, mut rx) = observer(&sim.ws_url()).await;
    state.disconnect().await;
    assert_eq!(alarm_seen(&mut rx, Duration::from_secs(2)).await, Some(3));
    let m = sim.machine();
    assert_eq!(m.state, SimState::Alarm);
    assert!(!m.torch && m.mpos[0] < 900.0);
}

#[tokio::test]
async fn quitting_during_a_job_resets() {
    let sim = sim().await;
    let (state, _rec) = cutting(&sim).await;
    let (_watch, mut rx) = observer(&sim.ws_url()).await;
    shutdown(&state).await;
    assert_eq!(alarm_seen(&mut rx, Duration::from_secs(2)).await, Some(3));
    assert!(!sim.machine().torch);
}

/// A jog is cancelled, not reset: it stops without an alarm.
#[tokio::test]
async fn disconnect_while_jogging_cancels_the_jog() {
    let sim = sim().await;
    let (state, _rec) = connected(&sim.ws_url()).await;
    state.send("$J=G91 X500 F1000").await.unwrap();
    until("jogging", || sim.machine().state == SimState::Jog).await;
    let (_watch, mut rx) = observer(&sim.ws_url()).await;
    state.disconnect().await;
    assert_eq!(alarm_seen(&mut rx, Duration::from_millis(300)).await, None);
    let x = {
        let m = sim.machine();
        assert_eq!(m.state, SimState::Idle);
        m.mpos[0]
    };
    assert!(x < 500.0);
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(sim.machine().mpos[0], x, "stands still");
}

/// After a reconnect the session knows nothing of a file job still running on the controller;
/// the reports show it, and the console, a new job and a disconnect respect it.
#[tokio::test]
async fn file_job_on_the_controller_locks_the_console_and_is_reset_on_disconnect() {
    let sim = sim().await;
    let (state, rec) = connected(&sim.ws_url()).await;
    {
        let mut m = sim.machine();
        m.sd_files
            .insert("kerf-job.nc".into(), "G1 X900 F600\n".into());
        assert_eq!(m.execute("$SD/Run=/kerf-job.nc"), ["ok"]);
    }
    until("SD report", || rec.saw_sd()).await;
    let err = state.send("G0 X1").await.unwrap_err();
    assert!(err.contains("SD-Karte"), "{err}");
    assert_eq!(
        state.job_start(rec.clone(), lines("G0 X1"), false),
        Err("Es läuft schon ein Job".into())
    );
    state.disconnect().await;
    let m = sim.machine();
    assert_eq!(m.state, SimState::Alarm, "the reset stopped the file");
    assert!(m.mpos[0] < 900.0);
}

#[tokio::test]
async fn console_and_second_job_are_refused_while_a_job_runs() {
    let sim = sim().await;
    let (state, rec) = cutting(&sim).await;
    assert_eq!(
        state.send("G0 X1").await,
        Err("Während ein Job läuft, ist die Konsole gesperrt".into())
    );
    assert_eq!(
        state.job_start(rec.clone(), lines("G0 X1"), false),
        Err("Es läuft schon ein Job".into())
    );
    assert_eq!(
        state.job_start(rec.clone(), Vec::new(), false),
        Err("Der Job ist leer".into())
    );
}

/// A console line's `ok` must never count as a job line's: the job waits for the answer.
#[tokio::test]
async fn job_waits_for_the_console_answer() {
    let mut ctl = Scripted::start().await.unwrap();
    let state = MachineState::default();
    let rec = Arc::new(Recorder::default());
    state
        .connect(rec.clone(), Target::Controller { url: ctl.ws_url() })
        .await
        .unwrap();
    let script = async {
        assert_eq!(ctl.line().await.unwrap(), "G0 X1");
        assert_eq!(
            state.job_start(rec.clone(), lines("G0 X2"), false),
            Err("Ein Konsolenbefehl ist noch unterwegs, bitte gleich nochmal".into())
        );
        ctl.send_line("ok");
    };
    let (sent, ()) = tokio::join!(state.send("G0 X1"), script);
    sent.unwrap();
    state.job_start(rec.clone(), lines("G0 X2"), false).unwrap();
    assert_eq!(ctl.line().await.unwrap(), "G0 X2");
}

#[tokio::test]
async fn reset_cancels_the_job() {
    let sim = sim().await;
    let (state, rec) = cutting(&sim).await;
    state.realtime(Realtime::Reset).unwrap();
    until("job end", || rec.job_end().is_some()).await;
    assert_eq!(rec.job_end().unwrap()["kind"], "cancelled");
    until("alarm", || sim.machine().state == SimState::Alarm).await;
    assert!(!sim.machine().torch);
}

/// Every event carries its session; after a reconnect only the new id comes.
#[tokio::test]
async fn events_carry_their_session() {
    let sim = sim().await;
    let (state, rec) = connected(&sim.ws_url()).await;
    let again = state
        .connect(rec.clone(), Target::Controller { url: sim.ws_url() })
        .await
        .unwrap();
    assert_eq!(again.session, 2);
    let from = rec.machine.lock().unwrap().len();
    until("a report of session 2", || {
        rec.machine.lock().unwrap()[from..]
            .iter()
            .any(|(_, v)| v["value"]["type"] == "status")
    })
    .await;
    let events = rec.machine.lock().unwrap();
    assert!(events.iter().any(|(id, _)| *id == 1));
    assert!(events[from..].iter().all(|(id, _)| *id == 2));
    assert!(
        events.windows(2).all(|w| w[0].0 <= w[1].0),
        "no late event of session 1"
    );
}
