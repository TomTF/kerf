//! Client against the simulator: the same path the app uses with the real controller.

use kerf_fluidnc::client::Event;
use kerf_fluidnc::{Connection, MachineState, Message, Realtime};
use std::time::Duration;
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::TryRecvError;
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
    use kerf_fluidnc::job::{JobEnd, Step, run_sd, stream};
    use tokio::sync::watch;

    /// Lines the controller has accepted, by a step of a job without ohmic sensing.
    fn lines_of(s: Step) -> usize {
        match s {
            Step::Progress(p) => p.acked,
            Step::Probed { .. } => panic!("no ohmic sensing here"),
        }
    }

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
            stream(&conn, &job, false, cancel, |p| acked.push(lines_of(p))),
        )
        .await
        .expect("job within 10 s");
        assert_eq!(end, JobEnd::Done);
        assert_eq!(acked, (1..=job.len()).collect::<Vec<_>>());
        let m = _sim.machine();
        assert!((m.mpos[0] - 40.0).abs() < 1e-6, "{:?}", m.mpos);
        assert!(!m.torch, "M5 ran");
    }

    /// The UI's "Antasten testen" (`probeTest` in ui/src/lib/jog.ts), streamed like any job: the
    /// probe line is answered only when the head touched, and the head then lifts 5 mm.
    #[tokio::test]
    async fn probe_test_waits_for_the_touch() {
        let (sim, conn) = unlocked().await;
        let (_tx, cancel) = watch::channel(false);
        // 20 mm above the simulated sheet, then the UI's lines.
        let job = lines("G0 Z-60\nG91 G21\nG38.2 Z-30 F300\nG0 Z5\nG90");
        let started = std::time::Instant::now();
        let mut acks = Vec::new();
        let end = timeout(
            Duration::from_secs(15),
            stream(&conn, &job, false, cancel, |p| {
                acks.push((lines_of(p), started.elapsed()))
            }),
        )
        .await
        .expect("job within 15 s");
        assert_eq!(end, JobEnd::Done);
        let at = |n: usize| acks.iter().find(|(a, _)| *a == n).unwrap().1;
        // 20 mm at 300 mm/min take 4 s.
        assert!(
            at(3) - at(2) >= Duration::from_millis(3900),
            "G38.2 answered when it touched: {acks:?}"
        );
        let z = sim.machine().mpos[2];
        assert!((z - (kerf_sim::machine::SHEET_Z + 5.0)).abs() < 1e-6, "{z}");
    }

    /// The controller stands idle during a dwell and the wait for arc OK, with the line still
    /// unanswered: neither counts as done nor as a lost answer (`ACK_IDLE`).
    #[tokio::test]
    async fn idle_while_dwelling_is_neither_done_nor_lost() {
        let (sim, conn) = unlocked().await;
        let mut rx = conn.subscribe();
        let (_tx, cancel) = watch::channel(false);
        let job = lines("G0 X20\nM3 S1000\nG4 P1\nM5\nG0 X40");
        let started = std::time::Instant::now();
        let mut acks = Vec::new();
        let end = timeout(
            Duration::from_secs(10),
            stream(&conn, &job, false, cancel, |p| {
                acks.push((lines_of(p), started.elapsed()))
            }),
        )
        .await
        .expect("job within 10 s");
        assert_eq!(end, JobEnd::Done);
        assert!(
            (sim.machine().mpos[0] - 40.0).abs() < 1e-6,
            "ran to the end"
        );
        let at = |n: usize| acks.iter().find(|(a, _)| *a == n).unwrap().1;
        assert!(
            at(3) - at(2) >= Duration::from_millis(950),
            "G4 answered after its second: {acks:?}"
        );
        let mut idle_at_20 = false;
        loop {
            match rx.try_recv() {
                Ok(Event::Message(Message::Status(s))) => {
                    idle_at_20 |= s.state == MachineState::Idle
                        && s.mpos.is_some_and(|p| (p.x - 20.0).abs() < 1e-6);
                }
                Ok(_) | Err(TryRecvError::Lagged(_)) => {}
                Err(_) => break,
            }
        }
        assert!(idle_at_20, "the controller reported Idle while it dwelled");
    }

    #[tokio::test]
    async fn alarm_in_the_middle_ends_the_job() {
        let (sim, conn) = unlocked().await;
        let (_tx, cancel) = watch::channel(false);
        // The second line leaves the travel: FluidNC alarms before moving and never answers it.
        let job = lines("G0 X10\nG0 X-5\nG0 X20");
        let end = timeout(
            Duration::from_secs(5),
            stream(&conn, &job, false, cancel, |_| {}),
        )
        .await
        .expect("no hang");
        assert_eq!(end, JobEnd::Alarm { code: 2 });
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(sim.machine().mpos[0] <= 10.0, "line 3 never ran");
    }

    #[tokio::test]
    async fn link_lost_in_the_middle() {
        let (sim, conn) = unlocked().await;
        let (_tx, cancel) = watch::channel(false);
        let job = lines("G1 X900 F600\nG1 X0");
        let (seen, mut first) = tokio::sync::mpsc::unbounded_channel();
        let run = stream(&conn, &job, false, cancel, move |p| {
            let _ = seen.send(lines_of(p));
        });
        let cut = async move {
            first.recv().await;
            drop(sim);
        };
        let (end, ()) = timeout(Duration::from_secs(5), async { tokio::join!(run, cut) })
            .await
            .expect("job ends within 5 s");
        assert!(matches!(end, JobEnd::Lost { .. }), "{end:?}");
    }

    /// A feed hold after the last `ok` must not count as idle, so not as done.
    #[tokio::test]
    async fn feed_hold_before_the_end_is_not_done() {
        let (sim, conn) = unlocked().await;
        let (_tx, cancel) = watch::channel(false);
        let job = lines("G1 X200 F3000");
        let run = stream(&conn, &job, false, cancel, |_| {
            conn.realtime(Realtime::FeedHold).unwrap();
        });
        tokio::pin!(run);
        assert!(
            timeout(Duration::from_millis(800), &mut run).await.is_err(),
            "still holding, not done"
        );
        let held = sim.machine().mpos[0];
        assert!(held < 200.0);
        conn.realtime(Realtime::CycleStart).unwrap();
        let end = timeout(Duration::from_secs(10), run).await.unwrap();
        assert_eq!(end, JobEnd::Done);
        assert!((sim.machine().mpos[0] - 200.0).abs() < 1e-6);
    }

    #[tokio::test]
    async fn rejected_line_stops_and_resets() {
        let (_sim, conn) = unlocked().await;
        let mut rx = conn.subscribe();
        let (_tx, cancel) = watch::channel(false);
        let job = lines("G0 X10\nG1 X20\nG0 X30");
        let end = stream(&conn, &job, false, cancel, |_| {}).await;
        assert_eq!(end, JobEnd::Rejected { index: 1, code: 22 }); // G1 without feed rate
        wait_for(&mut rx, |e| matches!(e, Event::Message(Message::Alarm(3)))).await;
    }

    /// Cancel while the cut runs: the reset reaches the controller (alarm 3), the torch goes
    /// off and the line after the cut never runs.
    #[tokio::test]
    async fn cancel_stops_sending() {
        let (sim, conn) = unlocked().await;
        let mut rx = conn.subscribe();
        let (tx, cancel) = watch::channel(false);
        let job = lines("M3\nG1 X500 F3000\nG0 X10");
        let end = stream(&conn, &job, false, cancel, |p| {
            assert!(sim.machine().torch || lines_of(p) < 1);
            if lines_of(p) == 2 {
                let _ = tx.send(true);
            }
        })
        .await;
        assert_eq!(end, JobEnd::Cancelled);
        let mut xs = Vec::new();
        timeout(Duration::from_secs(2), async {
            loop {
                match rx.recv().await.unwrap() {
                    Event::Message(Message::Alarm(3)) => break,
                    Event::Message(Message::Status(s)) => xs.push(s.mpos.unwrap().x),
                    _ => {}
                }
            }
        })
        .await
        .expect("ALARM:3 from the reset");
        tokio::time::sleep(Duration::from_millis(300)).await;
        let m = sim.machine();
        assert!(!m.torch && !m.thc_enable);
        assert!(m.mpos[0] < 500.0);
        xs.push(m.mpos[0]);
        assert!(
            xs.windows(2).all(|w| w[1] >= w[0]),
            "never back to X10: {xs:?}"
        );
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
        assert_eq!(end, JobEnd::Rejected { index: 1, code: 22 });
        // The first move was still running: the reset stops it (alarm 3, like FluidNC).
        wait_for(&mut rx, |e| state_is(e, MachineState::Alarm)).await;
    }

    /// The controller names the line it stopped at; it is not the last line known done.
    #[tokio::test]
    async fn sd_job_error_names_the_rejected_line() {
        let (sim, conn) = unlocked().await;
        let host = kerf_fluidnc::http::http_host(&sim.ws_url()).unwrap();
        let lines: Vec<String> = ["G90 G21", "G1 X30 F6000", "G1 Y10 F0", "G0 X0"]
            .map(String::from)
            .into();
        let (_tx, cancel) = watch::channel(false);
        let end = run_sd(&conn, &host, &lines, cancel, |_| {}).await;
        assert_eq!(end, JobEnd::Rejected { index: 2, code: 22 });
    }

    #[tokio::test]
    async fn sd_upload_failure_sends_nothing() {
        let (sim, conn) = unlocked().await;
        let mut rx = conn.subscribe();
        let (_tx, cancel) = watch::channel(false);
        let end = run_sd(&conn, "127.0.0.1:1", &lines("G1 X10 F100"), cancel, |_| {}).await;
        let JobEnd::Lost { reason } = end else {
            panic!("{end:?}")
        };
        assert!(reason.starts_with("Hochladen auf die SD-Karte"), "{reason}");
        // No reset and no start: the controller stays idle and unlocked.
        let ev = wait_for(&mut rx, |e| matches!(e, Event::Message(Message::Status(_)))).await;
        assert!(state_is(&ev, MachineState::Idle));
        assert_eq!(sim.machine().state, kerf_sim::machine::State::Idle);
    }

    #[tokio::test]
    async fn sd_start_refused_in_alarm() {
        let sim = kerf_sim::Simulator::start(([127, 0, 0, 1], 0).into())
            .await
            .unwrap();
        let conn = Connection::connect(&sim.ws_url(), Duration::from_millis(20))
            .await
            .unwrap();
        let host = kerf_fluidnc::http::http_host(&sim.ws_url()).unwrap();
        let (_tx, cancel) = watch::channel(false);
        let end = run_sd(&conn, &host, &lines("G1 X10 F100"), cancel, |_| {}).await;
        assert_eq!(end, JobEnd::Rejected { index: 0, code: 9 });
    }

    /// The SD job runs on when the link drops: the job ends as detached, not lost.
    #[tokio::test]
    async fn sd_job_detaches_when_the_link_drops() {
        let (sim, conn) = unlocked().await;
        let host = kerf_fluidnc::http::http_host(&sim.ws_url()).unwrap();
        let mut rx = conn.subscribe();
        let (_tx, cancel) = watch::channel(false);
        let job = lines("G1 X900 F600");
        let job = run_sd(&conn, &host, &job, cancel, |_| {});
        let cut = async move {
            wait_for(
                &mut rx,
                |e| matches!(e, Event::Message(Message::Status(st)) if st.sd.is_some()),
            )
            .await;
            drop(sim);
        };
        let (end, ()) = timeout(Duration::from_secs(5), async { tokio::join!(job, cut) })
            .await
            .expect("job ends within 5 s");
        assert!(matches!(end, JobEnd::Detached { .. }), "{end:?}");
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

/// Ohmic sensing: Kerf finds out after each probe which contact stopped it.
mod ohmic {
    use super::*;
    use kerf_fluidnc::Contact;
    use kerf_fluidnc::job::{JobEnd, Step, stream};
    use kerf_sim::machine::{Ohmic, SHEET_Z};
    use tokio::sync::watch;

    const TRAVEL: f64 = 1.5;

    /// Probes at two places like Kerf's own programs, then 5 mm above the sheet.
    const JOB: &str = "G90 G21 G17 G94 G54\nG53 G0 Z-70\nG38.2 Z-95 F1000\nG53 G0 Z#5063\n\
        G10 L20 P1 Z-1.5\nG0 X20 Y0 Z8\nG38.2 Z-10 F1000\nG53 G0 Z#5063\nG10 L20 P1 Z-1.5\n\
        G0 X20 Y0 Z5";

    /// Runs the job; the end, the contacts by line, and how high over the sheet the torch ends.
    async fn run(
        wired: Option<Ohmic>,
        ohmic: bool,
        job: &str,
    ) -> (JobEnd, Vec<(usize, Contact)>, f64) {
        let sim = kerf_sim::Simulator::start(([127, 0, 0, 1], 0).into())
            .await
            .unwrap();
        sim.machine().ohmic = wired;
        let conn = Connection::connect(&sim.ws_url(), Duration::from_millis(50))
            .await
            .unwrap();
        let mut rx = conn.subscribe();
        conn.send_line("$X").await.unwrap();
        wait_for(&mut rx, |e| matches!(e, Event::Message(Message::Ok))).await;
        let job: Vec<String> = job.lines().map(|l| l.trim().to_owned()).collect();
        let (_tx, cancel) = watch::channel(false);
        let mut by = Vec::new();
        let end = timeout(
            Duration::from_secs(20),
            stream(&conn, &job, ohmic, cancel, |s| {
                if let Step::Probed { index, by: b } = s {
                    by.push((index, b));
                }
            }),
        )
        .await
        .expect("no hang");
        let z = sim.machine().mpos[2];
        (end, by, z - (SHEET_Z + TRAVEL))
    }

    fn wired(lag: f64) -> Option<Ohmic> {
        Some(Ohmic {
            lag,
            switch_travel: TRAVEL,
        })
    }

    #[tokio::test]
    async fn the_height_is_right_whichever_contact_it_was() {
        for (lag, by) in [
            // On bare metal; the torch runs on 2.3 mm and closes the switch as well.
            (0.0, Contact::Ohmic),
            // Never.
            (1000.0, Contact::Float),
            // Only after the switch had stopped the probe: both are closed then too.
            (2.0, Contact::Float),
        ] {
            let (end, seen, height) = run(wired(lag), true, JOB).await;
            assert_eq!(end, JobEnd::Done, "lag {lag}");
            assert_eq!(seen, [(2, by), (6, by)], "lag {lag}");
            assert!((height - 5.0).abs() < 0.01, "lag {lag}: {height} mm");
        }
    }

    /// Switched off, nothing is asked and every line goes out as it is.
    #[tokio::test]
    async fn off_is_as_before() {
        let (end, seen, height) = run(None, false, JOB).await;
        assert_eq!(end, JobEnd::Done);
        assert_eq!(seen, []);
        assert!((height - 5.0).abs() < 0.01, "{height} mm");
    }

    /// The setting without the wiring: no contact shows, so no height is guessed.
    #[tokio::test]
    async fn without_a_contact_the_job_ends_before_the_height_is_set() {
        let (end, seen, _) = run(None, true, JOB).await;
        assert_eq!(end, JobEnd::NoContact { index: 2 });
        assert_eq!(seen, []);
    }

    /// The probe of another program: Kerf does not touch what follows it.
    #[tokio::test]
    async fn a_probe_that_is_not_kerfs_stays_as_it_is() {
        let (end, seen, _) = run(
            wired(0.0),
            true,
            "G90\nG38.2 Z-95 F1000\nG10 L20 P1 Z-1.5\nG0 Z5",
        )
        .await;
        assert_eq!(end, JobEnd::Done);
        assert_eq!(seen, []);
    }
}
