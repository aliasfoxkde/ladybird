from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
os.chdir("/var/tmp/site")
class H(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
ThreadingHTTPServer(("127.0.0.1",8902), H).serve_forever()
