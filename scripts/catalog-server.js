'use strict';

// 本地模型目录服务：把内置模型清单当成一个可访问的远程目录发出去。
// 用途：一台机器当目录源，局域网里其他机器在设置里填这个地址即可同步清单与下载地址。
// 只发清单，不发模型文件本身；文件仍然由各机器按清单里的地址自己下载并校验。
const http = require('http');
const path = require('path');
const { PACKS } = require('../core/model-catalog');

const port = Number(process.argv[2] || process.env.CATALOG_PORT || 8765);
const host = process.argv[3] || '0.0.0.0';

function payload() {
  return JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), packs: PACKS }, null, 2);
}

const server = http.createServer((req, res) => {
  const url = String(req.url || '/').split('?')[0];
  if (url === '/catalog.json' || url === '/' || url === '/index.json') {
    const body = payload();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('只有 /catalog.json');
});

server.listen(port, host, () => {
  console.log('目录服务已启动：http://' + host + ':' + port + '/catalog.json');
  console.log('共 ' + PACKS.length + ' 个模型包');
  console.log('在本机设置里填 http://127.0.0.1:' + port + '/catalog.json 即可；同网段其他机器用本机内网地址。');
  console.log('目录文件：' + path.join('core', 'model-catalog.js'));
});
