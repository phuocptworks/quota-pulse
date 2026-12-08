"""Harness local kiểm tra report.js với CLI thật; không thay Tauri hoặc desktop."""
import http.server,json,pathlib,subprocess,tempfile
root=pathlib.Path(__file__).resolve().parents[1]
class Handler(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  name=self.path.lstrip('/') or 'index.html'
  if name not in ['index.html','report.js','style.css']:self.send_error(404);return
  data=(root/'ui'/name).read_bytes()
  if name=='index.html':
   data=data.replace(b'<script src="report.js">',b'<script>window.__TAURI__={core:{invoke:async(command,payload)=>{if(command!=="run_report")return {providers:[]};const r=await fetch("/report",{method:"POST",body:JSON.stringify(payload)});if(!r.ok)throw Error("report");return r.text();}}};</script><script src="report.js">').replace(b'<script src="app.js"></script>',b'')
  self.send_response(200);self.end_headers();self.wfile.write(data)
 def do_POST(self):
  if self.path!='/report':self.send_error(404);return
  payload=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  with tempfile.TemporaryDirectory() as tmp:
   p=subprocess.run([str(root/'target/debug/quota-pulse'),'report',*payload['args'],'--cache',tmp+'/cache/index.json'],capture_output=True,timeout=30)
   self.send_response(200 if p.returncode==0 else 400);self.end_headers();self.wfile.write(p.stdout if p.returncode==0 else b'{}')
http.server.HTTPServer(('127.0.0.1',18746),Handler).serve_forever()
