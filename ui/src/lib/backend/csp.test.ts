// What the installed app forbids (CSP in tauri.conf.json) and a browser lets pass: found only there.
import { beforeAll, describe, expect, it } from 'vitest';

type Fs = { readFileSync(p: string, e: string): string };
let page = '';
let csp: Record<string, string[]> = {};
beforeAll(async () => {
  const name = 'node:fs';
  const fs = (await import(/* @vite-ignore */ name)) as Fs;
  page = fs.readFileSync('ui/index.html', 'utf8');
  const conf = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8')) as { app: { security: { csp: string } } };
  csp = Object.fromEntries(conf.app.security.csp.split(';').map((d) => [d.trim().split(' ')[0]!, d.trim().split(' ').slice(1)]));
});

describe('the rules of the installed app', () => {
  it('let the commands to the Rust side through, and the small fonts vite puts into the CSS', () => {
    expect(csp['connect-src']).toEqual(expect.arrayContaining(['ipc:', 'http://ipc.localhost']));
    expect(csp['font-src']).toContain('data:');
  });

  it('block style attributes and inline scripts, so the page has none', () => {
    // Tauri adds a nonce for the <style> of the page, and with a nonce 'unsafe-inline' no longer counts.
    const body = page.slice(page.indexOf('<body'));
    expect(body).not.toMatch(/\sstyle=/);
    expect(page).not.toMatch(/<script(?![^>]*\ssrc=)/);
  });
});
