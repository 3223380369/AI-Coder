R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(// Store 32-element blocks as separate int8 values and half scales.
)"
R"(
)"
R"(kernel void kernel_fa_q8_rows_f16(
)"
R"(        global const char * src, ulong off_src, ulong nb1, ulong nb2,
)"
R"(        global char * dq, global half * dd,
)"
R"(        int ne0, int nrow, int nhead
)"
R"() {
)"
R"(    const int nblk = ne0 / 32;
)"
R"(    const int gid  = get_global_id(0);
)"
R"(    if (gid >= nblk*nrow*nhead) {
)"
R"(        return;
)"
R"(    }
)"
R"(    const int b = gid % nblk;
)"
R"(    const int r = (gid / nblk) % nrow;
)"
R"(    const int h = gid / (nblk*nrow);
)"
R"(
)"
R"(    global const half * p = (global const half *)(src + off_src + (ulong)h*nb2 + (ulong)r*nb1) + b*32;
)"
R"(    float v[32];
)"
R"(    float amax = 0.0f;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 8; ++i) {
)"
R"(        const float4 x = convert_float4(vload4(i, p));
)"
R"(        v[i*4+0] = x.s0;
)"
R"(        v[i*4+1] = x.s1;
)"
R"(        v[i*4+2] = x.s2;
)"
R"(        v[i*4+3] = x.s3;
)"
R"(        amax = fmax(amax, fmax(fmax(fabs(x.s0), fabs(x.s1)), fmax(fabs(x.s2), fabs(x.s3))));
)"
R"(    }
)"
R"(    const float d  = amax / 127.0f;
)"
R"(    const float id = amax > 0.0f ? 127.0f / amax : 0.0f;
)"
R"(    const size_t row = (size_t)h*nrow + r;
)"
R"(    dd[row*nblk + b] = (half)d;
)"
R"(    global char * q = dq + row*ne0 + b*32;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 32; ++i) {
)"
R"(        q[i] = (char)clamp((int)rint(v[i]*id), -127, 127);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_fa_q8_rows_f32(
)"
R"(        global const char * src, ulong off_src, ulong nb1, ulong nb2,
)"
R"(        global char * dq, global half * dd,
)"
R"(        int ne0, int nrow, int nhead
)"
R"() {
)"
R"(    const int nblk = ne0 / 32;
)"
R"(    const int gid  = get_global_id(0);
)"
R"(    if (gid >= nblk*nrow*nhead) {
)"
R"(        return;
)"
R"(    }
)"
R"(    const int b = gid % nblk;
)"
R"(    const int r = (gid / nblk) % nrow;
)"
R"(    const int h = gid / (nblk*nrow);
)"
R"(
)"
R"(    global const float * p = (global const float *)(src + off_src + (ulong)h*nb2 + (ulong)r*nb1) + b*32;
)"
R"(    float v[32];
)"
R"(    float amax = 0.0f;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 8; ++i) {
)"
R"(        const float4 x = vload4(i, p);
)"
R"(        v[i*4+0] = x.s0;
)"
R"(        v[i*4+1] = x.s1;
)"
R"(        v[i*4+2] = x.s2;
)"
R"(        v[i*4+3] = x.s3;
)"
R"(        amax = fmax(amax, fmax(fmax(fabs(x.s0), fabs(x.s1)), fmax(fabs(x.s2), fabs(x.s3))));
)"
R"(    }
)"
R"(    const float d  = amax / 127.0f;
)"
R"(    const float id = amax > 0.0f ? 127.0f / amax : 0.0f;
)"
R"(    const size_t row = (size_t)h*nrow + r;
)"
R"(    dd[row*nblk + b] = (half)d;
)"
R"(    global char * q = dq + row*ne0 + b*32;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 32; ++i) {
)"
R"(        q[i] = (char)clamp((int)rint(v[i]*id), -127, 127);
)"
R"(    }
)"
R"(}
)"
