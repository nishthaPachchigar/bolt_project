const http = require('http');

const data = JSON.stringify({prompt: 'build a react website'});

const req = http.request({hostname: 'localhost', port: 3000, path: '/template', method: 'POST', headers: {'Content-Type': 'application/json', 'Content-Length': data.length}}, res => {
  console.log('Status code:', res.statusCode);
  console.log('Headers:', JSON.stringify(res.headers));
  res.on('data', chunk => {
    console.log('Body chunk:', chunk.toString());
    body += chunk;
  });
  res.on('end', () => {
    console.log('Response body:', body);
    console.log('Test complete');
    process.exit(0);
  });
});

let body = '';
req.on('error', e => {
  console.error('Error:', e.message);
  process.exit(1);
});

req.write(data);
req.end();

// Timeout after 5 seconds
const timeout = setTimeout(() => {
  console.log('Timeout exceeded');
  req.destroy();
  process.exit(1);
}, 5000);