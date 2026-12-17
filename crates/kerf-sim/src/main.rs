//! `kerf-sim [addr]`: runs the FluidNC simulator, default `127.0.0.1:8081`.

use std::net::SocketAddr;

#[tokio::main]
async fn main() -> std::io::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();
    let addr: SocketAddr = match std::env::args().nth(1) {
        Some(a) => a
            .parse()
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidInput, e))?,
        None => SocketAddr::from(([127, 0, 0, 1], 8081)),
    };
    let sim = kerf_sim::Simulator::start(addr).await?;
    tracing::info!(
        "FluidNC simulator on {} (HTTP: http://{}/command?plain=$I)",
        sim.ws_url(),
        sim.addr
    );
    tracing::info!("THC simulator on {}", sim.thc_url());
    tokio::signal::ctrl_c().await?;
    Ok(())
}
