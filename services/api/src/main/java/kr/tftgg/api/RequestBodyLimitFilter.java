package kr.tftgg.api;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.*;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
class RequestBodyLimitFilter extends OncePerRequestFilter {
    static final int MAX_BYTES=8*1024*1024;
    private static final Set<String> BODY_METHODS=Set.of("POST","PUT","PATCH");
    @Override protected boolean shouldNotFilter(HttpServletRequest request) {
        return !BODY_METHODS.contains(request.getMethod());
    }
    @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws ServletException,IOException {
        if (request.getContentLengthLong()>MAX_BYTES) { reject(response); return; }
        // Count actual bytes. Content-Length may be absent for chunked requests.
        byte[] body=request.getInputStream().readNBytes(MAX_BYTES+1);
        if (body.length>MAX_BYTES) { reject(response); return; }
        chain.doFilter(new BoundedRequest(request,body),response);
    }
    private void reject(HttpServletResponse response) throws IOException {
        response.setStatus(413); response.setContentType("application/json"); response.setCharacterEncoding("UTF-8");
        response.getWriter().write("{\"code\":\"PAYLOAD_TOO_LARGE\",\"message\":\"요청 데이터는 8MiB를 넘을 수 없습니다.\",\"details\":{}}");
    }
    private static final class BoundedRequest extends HttpServletRequestWrapper {
        private final byte[] body;
        BoundedRequest(HttpServletRequest request,byte[] body) { super(request); this.body=body; }
        @Override public int getContentLength() { return body.length; }
        @Override public long getContentLengthLong() { return body.length; }
        @Override public ServletInputStream getInputStream() {
            ByteArrayInputStream input=new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override public int read() { return input.read(); }
                @Override public int read(byte[] bytes,int offset,int length) { return input.read(bytes,offset,length); }
                @Override public boolean isFinished() { return input.available()==0; }
                @Override public boolean isReady() { return true; }
                @Override public void setReadListener(ReadListener listener) {
                    try { if (!isFinished()) listener.onDataAvailable(); if (isFinished()) listener.onAllDataRead(); }
                    catch (IOException exception) { listener.onError(exception); }
                }
            };
        }
        @Override public BufferedReader getReader() {
            Charset charset=getCharacterEncoding()==null?StandardCharsets.UTF_8:Charset.forName(getCharacterEncoding());
            return new BufferedReader(new InputStreamReader(getInputStream(),charset));
        }
    }
}
