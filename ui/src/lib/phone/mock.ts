/**
 * A stand-in for the phone in a browser: `?phone=paired`, `?phone=offline` (no network). What a phone
 * does is played with `window.kerfPhone(event)`.
 */
import type { PhoneBackend, PhoneEvent } from './backend';

/** The code for a made-up address: `cargo run -p kerf-phone --example page -- qr`. */
const QR = {
  size: 41,
  path: 'M4 4h7v1h-7zM12 4h2v1h-2zM15 4h3v1h-3zM21 4h1v1h-1zM23 4h1v1h-1zM26 4h3v1h-3zM30 4h7v1h-7zM4 5h1v1h-1zM10 5h1v1h-1zM12 5h1v1h-1zM16 5h2v1h-2zM22 5h1v1h-1zM24 5h4v1h-4zM30 5h1v1h-1zM36 5h1v1h-1zM4 6h1v1h-1zM6 6h3v1h-3zM10 6h1v1h-1zM13 6h4v1h-4zM21 6h1v1h-1zM23 6h1v1h-1zM25 6h4v1h-4zM30 6h1v1h-1zM32 6h3v1h-3zM36 6h1v1h-1zM4 7h1v1h-1zM6 7h3v1h-3zM10 7h1v1h-1zM12 7h5v1h-5zM18 7h3v1h-3zM24 7h3v1h-3zM28 7h1v1h-1zM30 7h1v1h-1zM32 7h3v1h-3zM36 7h1v1h-1zM4 8h1v1h-1zM6 8h3v1h-3zM10 8h1v1h-1zM14 8h1v1h-1zM16 8h1v1h-1zM18 8h1v1h-1zM21 8h1v1h-1zM24 8h2v1h-2zM27 8h1v1h-1zM30 8h1v1h-1zM32 8h3v1h-3zM36 8h1v1h-1zM4 9h1v1h-1zM10 9h1v1h-1zM13 9h1v1h-1zM16 9h2v1h-2zM23 9h2v1h-2zM26 9h1v1h-1zM30 9h1v1h-1zM36 9h1v1h-1zM4 10h7v1h-7zM12 10h1v1h-1zM14 10h1v1h-1zM16 10h1v1h-1zM18 10h1v1h-1zM20 10h1v1h-1zM22 10h1v1h-1zM24 10h1v1h-1zM26 10h1v1h-1zM28 10h1v1h-1zM30 10h7v1h-7zM12 11h1v1h-1zM15 11h2v1h-2zM18 11h1v1h-1zM24 11h1v1h-1zM27 11h1v1h-1zM4 12h1v1h-1zM6 12h2v1h-2zM9 12h3v1h-3zM13 12h2v1h-2zM16 12h2v1h-2zM20 12h2v1h-2zM23 12h1v1h-1zM25 12h2v1h-2zM28 12h1v1h-1zM30 12h1v1h-1zM33 12h1v1h-1zM35 12h2v1h-2zM8 13h1v1h-1zM13 13h1v1h-1zM15 13h1v1h-1zM19 13h2v1h-2zM23 13h1v1h-1zM25 13h1v1h-1zM27 13h5v1h-5zM33 13h2v1h-2zM4 14h1v1h-1zM6 14h1v1h-1zM8 14h3v1h-3zM12 14h3v1h-3zM18 14h2v1h-2zM21 14h1v1h-1zM24 14h1v1h-1zM27 14h2v1h-2zM30 14h4v1h-4zM36 14h1v1h-1zM7 15h2v1h-2zM12 15h1v1h-1zM14 15h1v1h-1zM17 15h2v1h-2zM20 15h1v1h-1zM22 15h1v1h-1zM29 15h1v1h-1zM31 15h1v1h-1zM33 15h1v1h-1zM35 15h1v1h-1zM5 16h1v1h-1zM9 16h2v1h-2zM13 16h1v1h-1zM15 16h2v1h-2zM22 16h2v1h-2zM25 16h1v1h-1zM28 16h1v1h-1zM31 16h1v1h-1zM33 16h1v1h-1zM4 17h1v1h-1zM11 17h2v1h-2zM15 17h1v1h-1zM17 17h1v1h-1zM20 17h1v1h-1zM22 17h1v1h-1zM25 17h3v1h-3zM30 17h1v1h-1zM33 17h1v1h-1zM35 17h1v1h-1zM4 18h1v1h-1zM6 18h5v1h-5zM12 18h1v1h-1zM14 18h1v1h-1zM17 18h5v1h-5zM25 18h1v1h-1zM29 18h1v1h-1zM32 18h1v1h-1zM6 19h4v1h-4zM13 19h1v1h-1zM16 19h2v1h-2zM20 19h1v1h-1zM23 19h3v1h-3zM28 19h2v1h-2zM31 19h1v1h-1zM34 19h1v1h-1zM5 20h2v1h-2zM8 20h3v1h-3zM13 20h1v1h-1zM18 20h2v1h-2zM23 20h1v1h-1zM25 20h1v1h-1zM27 20h2v1h-2zM30 20h1v1h-1zM32 20h2v1h-2zM4 21h3v1h-3zM8 21h2v1h-2zM11 21h1v1h-1zM13 21h3v1h-3zM18 21h1v1h-1zM21 21h1v1h-1zM25 21h1v1h-1zM27 21h1v1h-1zM30 21h1v1h-1zM32 21h2v1h-2zM35 21h1v1h-1zM5 22h3v1h-3zM10 22h1v1h-1zM12 22h1v1h-1zM14 22h1v1h-1zM16 22h2v1h-2zM19 22h1v1h-1zM21 22h1v1h-1zM26 22h1v1h-1zM28 22h1v1h-1zM32 22h1v1h-1zM34 22h1v1h-1zM5 23h2v1h-2zM13 23h4v1h-4zM24 23h2v1h-2zM28 23h1v1h-1zM30 23h3v1h-3zM36 23h1v1h-1zM7 24h1v1h-1zM10 24h1v1h-1zM13 24h1v1h-1zM17 24h2v1h-2zM22 24h3v1h-3zM27 24h1v1h-1zM29 24h1v1h-1zM32 24h4v1h-4zM4 25h3v1h-3zM9 25h1v1h-1zM15 25h1v1h-1zM17 25h1v1h-1zM19 25h1v1h-1zM21 25h2v1h-2zM25 25h1v1h-1zM28 25h1v1h-1zM31 25h1v1h-1zM34 25h1v1h-1zM36 25h1v1h-1zM6 26h3v1h-3zM10 26h5v1h-5zM20 26h3v1h-3zM27 26h1v1h-1zM33 26h1v1h-1zM35 26h2v1h-2zM5 27h1v1h-1zM9 27h1v1h-1zM11 27h1v1h-1zM13 27h1v1h-1zM15 27h4v1h-4zM20 27h1v1h-1zM22 27h2v1h-2zM26 27h1v1h-1zM32 27h1v1h-1zM35 27h1v1h-1zM4 28h1v1h-1zM7 28h5v1h-5zM14 28h1v1h-1zM16 28h1v1h-1zM19 28h1v1h-1zM21 28h2v1h-2zM24 28h1v1h-1zM28 28h5v1h-5zM34 28h2v1h-2zM12 29h1v1h-1zM14 29h2v1h-2zM21 29h1v1h-1zM23 29h2v1h-2zM27 29h2v1h-2zM32 29h2v1h-2zM36 29h1v1h-1zM4 30h7v1h-7zM12 30h3v1h-3zM18 30h1v1h-1zM23 30h1v1h-1zM26 30h3v1h-3zM30 30h1v1h-1zM32 30h1v1h-1zM35 30h1v1h-1zM4 31h1v1h-1zM10 31h1v1h-1zM12 31h1v1h-1zM15 31h1v1h-1zM17 31h1v1h-1zM19 31h1v1h-1zM23 31h1v1h-1zM25 31h2v1h-2zM28 31h1v1h-1zM32 31h1v1h-1zM34 31h1v1h-1zM4 32h1v1h-1zM6 32h3v1h-3zM10 32h1v1h-1zM15 32h2v1h-2zM21 32h1v1h-1zM24 32h1v1h-1zM27 32h6v1h-6zM34 32h1v1h-1zM36 32h1v1h-1zM4 33h1v1h-1zM6 33h3v1h-3zM10 33h1v1h-1zM12 33h1v1h-1zM14 33h1v1h-1zM16 33h2v1h-2zM22 33h4v1h-4zM28 33h2v1h-2zM4 34h1v1h-1zM6 34h3v1h-3zM10 34h1v1h-1zM12 34h1v1h-1zM15 34h3v1h-3zM23 34h1v1h-1zM26 34h1v1h-1zM28 34h4v1h-4zM34 34h1v1h-1zM4 35h1v1h-1zM10 35h1v1h-1zM13 35h2v1h-2zM16 35h2v1h-2zM19 35h3v1h-3zM23 35h1v1h-1zM27 35h1v1h-1zM30 35h1v1h-1zM32 35h2v1h-2zM36 35h1v1h-1zM4 36h7v1h-7zM12 36h1v1h-1zM14 36h1v1h-1zM17 36h3v1h-3zM21 36h1v1h-1zM24 36h3v1h-3zM29 36h1v1h-1z',
};

export function createMockPhone(): PhoneBackend {
  const how = new URLSearchParams(location.search).get('phone');
  let paired = how === 'paired';
  return {
    link: async () => (how === 'offline' ? null : { address: '192.168.0.20:47815', qr: QR }),
    resume: async () => paired,
    hide: async () => {},
    stop: async () => {},
    async forget() {
      paired = false;
    },
    listen(on) {
      Object.assign(window, {
        kerfPhone(e: PhoneEvent) {
          paired = true;
          on(e);
        },
      });
    },
  };
}
