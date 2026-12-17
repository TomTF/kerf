//! The THC client against the simulated THC.

use kerf_thc::{Settings, ThcClient, ThcError};
use std::net::SocketAddr;
use std::time::Duration;

async fn sim() -> kerf_sim::Simulator {
    kerf_sim::Simulator::start(SocketAddr::from(([127, 0, 0, 1], 0))).await.unwrap()
}

#[tokio::test]
async fn reads_status_and_changes_settings() {
    let sim = sim().await;
    let thc = ThcClient::connect(&sim.thc_url()).await.unwrap();
    let mut status = thc.status();
    tokio::time::timeout(Duration::from_secs(2), status.wait_for(Option::is_some)).await.unwrap().unwrap();
    assert_eq!(status.borrow().as_ref().unwrap().state, "AUS");

    let before = thc.settings().await.unwrap();
    assert_eq!(before["targetVolts"], 120.0);
    let mut v = Settings::new();
    v.insert("targetVolts".into(), 131.0);
    let after = thc.set(v).await.unwrap();
    assert_eq!(after["targetVolts"], 131.0);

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
    tokio::time::timeout(Duration::from_secs(5), closed.wait_for(Option::is_some)).await.unwrap().unwrap();
}
