import {gzipSync} from 'node:zlib';
import {createServer} from 'node:http';
import worker from '../../apps/work-diary/dist/server/index.js';

// Serve the actual compiled tenant assets without any credentials, database or API access.
const server = createServer(async (req, res) => {
  try {
    const url = new URL('http://127.0.0.1' + req.url);
    const response = url.pathname.startsWith('/api/')
      ? Response.json({error: 'login required'}, {status: 401})
      : await worker.fetch(new Request(url), {}, {});
    const headers = Object.fromEntries(response.headers);
    let body = Buffer.from(await response.arrayBuffer());
    if (/gzip/.test(req.headers['accept-encoding'] || '') && /javascript|text|json|svg/.test(headers['content-type'])) {
      body = gzipSync(body);
      headers['content-encoding'] = 'gzip';
    }
    res.writeHead(response.status, {...headers, 'content-length': body.length});
    res.end(body);
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
});
server.listen(0, '127.0.0.1', () => console.log('READY ' + server.address().port));
