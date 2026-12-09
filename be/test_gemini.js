const http = require('http');

const data = JSON.stringify({prompt: 'build a react website'});

const req = http.request({hostname: 'localhost', port: 3000, path: '/template', method: 'POST', headers: {'Content-Type': 'application/json', 'Content-Length': data.length}}, res => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    console.log('Response:', body);
    process.exit(0);
  });
});

req.on('error', e => {
  console.error('Error:', e.message);
  process.exit(1);
});

req.write(data);
req.end();