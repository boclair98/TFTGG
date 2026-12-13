import http from 'node:http';
import assert from 'node:assert/strict';

const status = await new Promise((resolve, reject) => {
  const request = http.request({ hostname: '127.0.0.1', port: 8080, path: '/api/v1/sessions', method: 'POST', headers: { 'Content-Type': 'application/json' } }, response => {
    response.resume(); response.once('end', () => resolve(response.statusCode));
  });
  request.on('error', reject);
  request.setTimeout(15000, () => request.destroy(new Error('HTTP verification timeout')));
  // Writing before end makes this an actual HTTP chunked request without Content-Length.
  request.write('{"padding":"');
  request.end('x'.repeat(8 * 1024 * 1024) + '"}');
});
assert.equal(status, 413);
const health = await fetch('http://127.0.0.1:8080/api/health').then(r => r.json());
assert.equal(health.status, 'UP'); assert.equal(health.database, 'UP');
console.log(JSON.stringify({ status: 'passed', chunkedOversizeStatus: status, serverRemainedAvailable: true }));
