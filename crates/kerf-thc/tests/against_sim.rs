//! The THC client against the simulated THC.

use kerf_thc::protocol::state;
use kerf_thc::{Settings, ThcClient, ThcError};
use std::net::SocketAddr;
use std::time::Duration;

async fn sim() -> kerf_sim::Simulator {
    kerf_sim::Simulator::start(SocketAddr::from(([127, 0, 0, 1], 0)))
        .await
        .unwrap()
}

#[tokio::test]
async fn reads_status_and_changes_settings() {
    let sim = sim().await;
    let thc = ThcClient::connect(&sim.thc_url()).await.unwrap();
    let mut status = thc.status();
    tokio::time::timeout(Duration::from_secs(2), status.wait_for(Option::is_some))
        .await
        .unwrap()
        .unwrap();
    let first = status.borrow().as_ref().unwrap().clone();
    // The name follows the device language; the code does not.
    assert_eq!((first.code, first.hold.as_str()), (state::OFF, ""));

    let before = thc.settings().await.unwrap();
    assert_eq!(before["targetVolts"], 120.0);
    let mut v = Settings::new();
    v.insert("targetVolts".into(), 131.0);
    let after = thc.set(v).await.unwrap();
    assert_eq!(after["targetVolts"], 131.0);

    // Two requests at once go out one after the other (the firmware queues only one).
    let (a, b) = tokio::join!(thc.settings(), thc.settings());
    assert_eq!(a.unwrap(), after);
    assert_eq!(b.unwrap(), after);

    let mut bad = Settings::new();
    bad.insert("stepsPerMm".into(), 400.0);
    assert!(matches!(thc.set(bad).await, Err(ThcError::Refused(_))));
}

#[tokio::test]
async fn ends_when_the_thc_goes_away() {
    let sim = sim().await;
    let thc = ThcClient::connect(&sim.thc_url()).await.unwrap();
    let mut closed = thc.closed();
    drop(sim);
    tokio::time::timeout(Duration::from_secs(5), closed.wait_for(Option::is_some))
        .await
        .unwrap()
        .unwrap();
}

/// The simulated THC follows the simulated machine: torch on and THC enabled near the sheet → it
/// pierces, then regulates; torch off → off.
#[tokio::test]
async fn follows_the_machine_through_a_cut() {
    use kerf_fluidnc::Connection;
    let sim = sim().await;
    let conn = Connection::connect(&sim.ws_url(), Duration::from_millis(100))
        .await
        .unwrap();
    let thc = ThcClient::connect(&sim.thc_url()).await.unwrap();
    let status = thc.status();
    // Down to 1,5 mm above the simulated sheet (machine Z −80), torch on, THC on.
    for line in [
        "$X",
        "G90 G21",
        "G0 Z-78.5",
        "M3",
        "M62 P0",
        "G4 P1.5",
        "M63 P0",
        "M5",
    ] {
        conn.send_line(line).await.unwrap();
    }
    let seen = |code: u8| {
        let mut s = status.clone();
        async move {
            tokio::time::timeout(
                Duration::from_secs(5),
                s.wait_for(|st| st.as_ref().is_some_and(|st| st.code == code)),
            )
            .await
            .is_ok()
        }
    };
    assert!(seen(kerf_thc::protocol::state::PIERCE).await, "pierce");
    assert!(seen(kerf_thc::protocol::state::ACTIVE).await, "active");
    assert!(seen(kerf_thc::protocol::state::OFF).await, "off after M5");
}
