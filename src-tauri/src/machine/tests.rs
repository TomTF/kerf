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
            None,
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
        .job_start(rec.clone(), lines("M3\nG1 X900 F600"), false, false)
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
    assert!(state.disconnect(true).await, "says the reset went out");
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
    assert!(!state.disconnect(true).await, "no reset for a jog");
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

/// Connected to the simulator while it runs a file job that this session did not start (as
/// after a reconnect): the session knows of it only from the reports.
async fn file_job_running(sim: &Simulator) -> (MachineState, Arc<Recorder>) {
    let (state, rec) = connected(&sim.ws_url()).await;
    {
        let mut m = sim.machine();
        m.sd_files
            .insert("kerf-job.nc".into(), "G1 X900 F600\n".into());
        assert_eq!(m.execute("$SD/Run=/kerf-job.nc"), ["ok"]);
    }
    until("SD report", || rec.saw_sd()).await;
    (state, rec)
}

/// After a reconnect the session knows nothing of a file job still running on the controller;
/// the reports show it, and the console, a new job and a disconnect that stops respect it.
#[tokio::test]
async fn file_job_on_the_controller_locks_the_console_and_is_reset_on_disconnect() {
    let sim = sim().await;
    let (state, rec) = file_job_running(&sim).await;
    let err = state.send("G0 X1").await.unwrap_err();
    assert!(err.contains("SD-Karte"), "{err}");
    assert_eq!(
        state.job_start(rec.clone(), lines("G0 X1"), false, false),
        Err("Es läuft schon ein Job".into())
    );
    assert!(state.disconnect(true).await);
    let m = sim.machine();
    assert_eq!(m.state, SimState::Alarm, "the reset stopped the file");
    assert!(m.mpos[0] < 900.0);
}

/// "Trennen, Job läuft weiter": the file job goes on, and nothing at all is sent.
#[tokio::test]
async fn file_job_on_the_controller_goes_on_when_disconnecting_without_stop() {
    let sim = sim().await;
    let (state, _rec) = file_job_running(&sim).await;
    let (_watch, mut rx) = observer(&sim.ws_url()).await;
    assert!(!state.disconnect(false).await);
    assert_eq!(alarm_seen(&mut rx, Duration::from_millis(300)).await, None);
    let x = sim.machine().mpos[0];
    until("still running", || {
        let m = sim.machine();
        m.state == SimState::Run && m.mpos[0] > x
    })
    .await;
}

/// Right after a connect no report has come yet. A disconnect that stops must not decide on
/// nothing: it asks for a report, sees the file job and resets it, and says so. Before, it only
/// cancelled a jog and the file went on cutting.
#[tokio::test]
async fn disconnect_right_after_connect_stops_a_file_job_not_seen_yet() {
    let sim = sim().await;
    {
        let mut m = sim.machine();
        m.execute("$X");
        m.sd_files
            .insert("kerf-job.nc".into(), "G1 X900 F600\n".into());
        assert_eq!(m.execute("$SD/Run=/kerf-job.nc"), ["ok"]);
    }
    until("file job runs", || sim.machine().state == SimState::Run).await;
    let state = MachineState::default();
    let rec = Arc::new(Recorder::default());
    state
        .connect(rec.clone(), Target::Controller { url: sim.ws_url() }, None)
        .await
        .unwrap();
    let reset = state.disconnect(true).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    let m = sim.machine();
    assert_eq!(m.state, SimState::Alarm, "the file job was stopped");
    assert!(m.mpos[0] < 900.0);
    assert!(reset, "says the reset went out");
}

/// A taken-over session says what runs there: the window reloaded mid-job must not take the
/// machine for idle.
#[tokio::test]
async fn a_taken_over_session_says_a_file_job_runs() {
    let sim = sim().await;
    let (state, rec) = file_job_running(&sim).await;
    let again = state
        .connect(rec.clone(), Target::Controller { url: sim.ws_url() }, None)
        .await
        .unwrap();
    assert_eq!(again.session, 1);
    assert_eq!(again.busy, Some(Busy::Sd));
}

/// Without `stop`, a job this session streams is reset all the same: it cannot go on alone.
#[tokio::test]
async fn own_job_is_reset_even_when_disconnecting_without_stop() {
    let sim = sim().await;
    let (state, _rec) = cutting(&sim).await;
    let (_watch, mut rx) = observer(&sim.ws_url()).await;
    state.disconnect(false).await;
    assert_eq!(alarm_seen(&mut rx, Duration::from_secs(2)).await, Some(3));
    assert!(!sim.machine().torch);
}

/// A connect to the same controller while a job runs (the window was reloaded) keeps the
/// session: no reset, the same id, and a later disconnect still stops the job.
#[tokio::test]
async fn connect_to_the_same_target_during_a_job_takes_the_session_over() {
    let sim = sim().await;
    let (state, rec) = cutting(&sim).await;
    let (_watch, mut rx) = observer(&sim.ws_url()).await;
    let again = state
        .connect(rec.clone(), Target::Controller { url: sim.ws_url() }, None)
        .await
        .unwrap();
    assert_eq!(again.session, 1);
    assert_eq!(again.busy, Some(Busy::Stream));
    assert_eq!(alarm_seen(&mut rx, Duration::from_millis(300)).await, None);
    {
        let m = sim.machine();
        assert!(m.state == SimState::Run && m.torch, "still cutting");
    }
    state.disconnect(true).await;
    assert_eq!(alarm_seen(&mut rx, Duration::from_secs(2)).await, Some(3));
}

/// A line break or a control byte would split a line or act at once (Ctrl-X resets).
#[tokio::test]
async fn lines_with_control_bytes_are_refused() {
    let sim = sim().await;
    let (state, rec) = connected(&sim.ws_url()).await;
    assert_eq!(
        state.send("G0 X1\nG0 X900").await,
        Err("Nicht gesendet: enthält einen Zeilenumbruch".into())
    );
    assert_eq!(
        state.send("G0 X1\r").await,
        Err("Nicht gesendet: enthält einen Zeilenumbruch".into())
    );
    assert_eq!(
        state.send("G0 X1\u{18}").await,
        Err("Nicht gesendet: enthält das Steuerzeichen 0x18".into())
    );
    assert_eq!(
        state.job_start(
            rec.clone(),
            vec!["G0 X1".into(), "G0 X2\rG0 X3".into()],
            false,
            false
        ),
        Err("Job nicht gestartet: Zeile 2 enthält einen Zeilenumbruch".into())
    );
    state.send("G0\tX1").await.unwrap();
}

/// FluidNC reads every byte from 0x80 up as a realtime command: "ü" (0xC3 0xBC) must not go out.
#[tokio::test]
async fn lines_beyond_ascii_are_refused() {
    let sim = sim().await;
    let (state, rec) = connected(&sim.ws_url()).await;
    let why = "enthält Zeichen, die die Steuerung als Sofortbefehl liest (z. B. Umlaute)";
    assert_eq!(
        state.send("G0 X1 (Tür)").await,
        Err(format!("Nicht gesendet: {why}"))
    );
    assert_eq!(
        state.send("G0 X1 \u{85}").await,
        Err(format!("Nicht gesendet: {why}"))
    );
    assert_eq!(
        state.job_start(
            rec.clone(),
            vec!["G0 X1".into(), "G0 X2".into(), "M117 Größe".into()],
            false,
            false
        ),
        Err(format!("Job nicht gestartet: Zeile 3 {why}"))
    );
    state.send("G0 X1 (Tuer)").await.unwrap();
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
        state.job_start(rec.clone(), lines("G0 X1"), false, false),
        Err("Es läuft schon ein Job".into())
    );
    assert_eq!(
        state.job_start(rec.clone(), Vec::new(), false, false),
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
        .connect(rec.clone(), Target::Controller { url: ctl.ws_url() }, None)
        .await
        .unwrap();
    let script = async {
        assert_eq!(ctl.line().await.unwrap(), "G0 X1");
        assert_eq!(
            state.job_start(rec.clone(), lines("G0 X2"), false, false),
            Err("Ein Konsolenbefehl ist noch unterwegs, bitte gleich nochmal".into())
        );
        ctl.send_line("ok");
    };
    let (sent, ()) = tokio::join!(state.send("G0 X1"), script);
    sent.unwrap();
    state
        .job_start(rec.clone(), lines("G0 X2"), false, false)
        .unwrap();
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
        .connect(rec.clone(), Target::Controller { url: sim.ws_url() }, None)
        .await
        .unwrap();
    assert_eq!(again.session, 2);
    assert_eq!(again.busy, None, "a new session");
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

/// Refusals follow the language the UI set (German until then).
#[test]
fn refusals_in_the_set_language() {
    use kerf_i18n::{Lang, scoped};
    let state = MachineState::default();
    let rec = Arc::new(Recorder::default());
    let both = |f: &dyn Fn() -> CmdResult| (scoped(Lang::De, f), scoped(Lang::En, f));
    assert_eq!(
        both(&|| state.job_start(rec.clone(), vec![], false, false)),
        (
            Err("Der Job ist leer".into()),
            Err("The job is empty".into())
        )
    );
    assert_eq!(
        both(&|| state.realtime(Realtime::Reset)),
        (Err("Nicht verbunden".into()), Err("Not connected".into()))
    );
    assert_eq!(
        both(&|| state.job_start(rec.clone(), vec!["G0 X1\n".into()], false, false)),
        (
            Err("Job nicht gestartet: Zeile 1 enthält einen Zeilenumbruch".into()),
            Err("Job not started: line 1 contains a line break".into())
        )
    );
}

/// With ohmic sensing the window learns which contact stopped each probe, and the height follows.
#[tokio::test]
async fn an_ohmic_probe_is_told_and_never_runs_from_the_sd_card() {
    let sim = sim().await;
    sim.machine().ohmic = Some(kerf_sim::machine::Ohmic {
        lag: 0.0,
        switch_travel: 1.5,
    });
    let (state, rec) = connected(&sim.ws_url()).await;
    let job = lines("G90\nG38.2 Z-95 F3000\nG53 G0 Z#5063\nG10 L20 P1 Z-1.5\nG0 Z5");
    assert_eq!(
        state.job_start(rec.clone(), job.clone(), true, true),
        Err(
            "Mit Ohmic Sensing läuft ein Job nur über die Verbindung, nicht von der SD-Karte"
                .into()
        )
    );
    state.job_start(rec.clone(), job, false, true).unwrap();
    until("the job ends", || rec.job_end().is_some()).await;
    assert_eq!(rec.job_end().unwrap()["kind"], "done");
    let jobs = rec.jobs.lock().unwrap();
    let told = |kind: &str| -> Vec<Value> {
        jobs.iter()
            .filter(|(_, v)| v["type"] == kind)
            .map(|(_, v)| v["value"].clone())
            .collect()
    };
    assert_eq!(
        told("probed"),
        [serde_json::json!({ "index": 1, "by": "ohmic" })]
    );
    assert_eq!(
        told("progress").last().unwrap(),
        &serde_json::json!({ "acked": 5, "total": 5 })
    );
    let above = sim.machine().mpos[2] - (kerf_sim::machine::SHEET_Z + 1.5);
    assert!((above - 5.0).abs() < 0.01, "{above} mm over the sheet");
}
