import { request } from 'node:http';

// Asks NEAPS and waits for the user's answer, however long it takes. fetch() is not used because it gives up after 5 minutes.
export function askNeaps(url, tool, input) {
  return new Promise((ok, fail) => {
    const req = request(url, { method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try { ok(JSON.parse(raw).allow === true); } catch (e) { fail(e); }
      });
      res.on('error', fail);
    });
    req.on('error', fail);
    req.end(JSON.stringify({ tool, input }));
  });
}
