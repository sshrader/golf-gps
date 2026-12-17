const http = require('http'), fs = require('fs'), path = require('path');
const page = path.join(__dirname, 'public', 'index.html');
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(page).pipe(res);
}).listen(process.env.PORT || 3000, '0.0.0.0');
