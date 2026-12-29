R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(#pragma OPENCL EXTENSION cl_qcom_reqd_sub_group_size : enable
)"
R"(
)"
R"(#define FA_KQVD_MAXC 32
)"
R"(
)"
R"(// Read F16 V in its cache layout. Share each V row across the queries and heads of one KV group.
)"
R"(// P8 and its block scales are expanded in local memory; KV splits write separate partial sums.
)"
R"(__attribute__((qcom_reqd_sub_group_size("half")))
)"
R"(kernel void kernel_fa_kqv_direct_f16(
)"
R"(        global const char  * v,
)"
R"(        ulong                off_v,
)"
R"(        ulong                v_nb1,
)"
R"(        ulong                v_nb2,
)"
R"(        global const uchar * pq,
)"
R"(        global const float * pd,
)"
R"(        global       float * part,       // [split][head][n_q][dv]
)"
R"(        int                  dv,
)"
R"(        int                  n_q,
)"
R"(        int                  gqa,
)"
R"(        int                  n_head,
)"
R"(        int                  nblk,
)"
R"(        int                  blk_per_split,
)"
R"(        int                  p_pitch
)"
R"() {
)"
R"(    const int lid     = get_local_id(0);
)"
R"(    const int d       = get_group_id(0)*128 + lid*2;
)"
R"(    const int head_kv = get_group_id(1);
)"
R"(    const int split   = get_group_id(2);
)"
R"(    const int ncol    = n_q*gqa;
)"
R"(    const int b0      = split*blk_per_split;
)"
R"(    const int b1      = min(b0 + blk_per_split, nblk);
)"
R"(    const int nbp     = p_pitch / 32;
)"
R"(
)"
R"(    __local float sh_p[32][FA_KQVD_MAXC];
)"
R"(
)"
R"(    float2 acc[FA_KQVD_MAXC];
)"
R"(    #pragma unroll
)"
R"(    for (int c = 0; c < FA_KQVD_MAXC; ++c) {
)"
R"(        acc[c] = (float2)(0.0f);
)"
R"(    }
)"
R"(
)"
R"(    global const char * vbase = v + off_v + (size_t)head_kv*v_nb2 + (size_t)d*sizeof(half);
)"
R"(
)"
R"(    for (int b = b0; b < b1; ++b) {
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        // Each lane expands 16 KV entries for one column.
)"
R"(        const int c  = lid % FA_KQVD_MAXC;
)"
R"(        const int r0 = (lid / FA_KQVD_MAXC)*16;
)"
R"(        float16 f = (float16)(0.0f);
)"
R"(        if (c < ncol) {
)"
R"(            const int n = c / gqa;
)"
R"(            const int h = head_kv*gqa + c % gqa;
)"
R"(            const size_t row = (size_t)h*n_q + n;
)"
R"(            const float sc = pd[row*nbp + b];
)"
R"(            const uchar16 u = vload16(0, pq + row*p_pitch + (size_t)b*32 + r0);
)"
R"(            f = convert_float16(u)*sc;
)"
R"(        }
)"
R"(        sh_p[r0+ 0][c] = f.s0; sh_p[r0+ 1][c] = f.s1; sh_p[r0+ 2][c] = f.s2; sh_p[r0+ 3][c] = f.s3;
)"
R"(        sh_p[r0+ 4][c] = f.s4; sh_p[r0+ 5][c] = f.s5; sh_p[r0+ 6][c] = f.s6; sh_p[r0+ 7][c] = f.s7;
)"
R"(        sh_p[r0+ 8][c] = f.s8; sh_p[r0+ 9][c] = f.s9; sh_p[r0+10][c] = f.sa; sh_p[r0+11][c] = f.sb;
)"
R"(        sh_p[r0+12][c] = f.sc; sh_p[r0+13][c] = f.sd; sh_p[r0+14][c] = f.se; sh_p[r0+15][c] = f.sf;
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(        global const char * vr = vbase + (size_t)b*32*v_nb1;
)"
R"(        for (int r = 0; r < 32; ++r) {
)"
R"(            const float2 x = vload_half2(0, (global const half *)(vr + (size_t)r*v_nb1));
)"
R"(            #pragma unroll
)"
R"(            for (int c = 0; c < FA_KQVD_MAXC; c += 4) {
)"
R"(                if (c < ncol) {
)"
R"(                    const float4 pv = vload4(0, &sh_p[r][c]);
)"
R"(                    acc[c+0] = mad((float2)(pv.x), x, acc[c+0]);
)"
R"(                    acc[c+1] = mad((float2)(pv.y), x, acc[c+1]);
)"
R"(                    acc[c+2] = mad((float2)(pv.z), x, acc[c+2]);
)"
R"(                    acc[c+3] = mad((float2)(pv.w), x, acc[c+3]);
)"
R"(                }
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(
)"
R"(    #pragma unroll
)"
R"(    for (int c = 0; c < FA_KQVD_MAXC; ++c) {
)"
R"(        if (c < ncol) {
)"
R"(            const int n = c / gqa;
)"
R"(            const int h = head_kv*gqa + c % gqa;
)"
R"(            vstore2(acc[c], 0, part + (((size_t)split*n_head + h)*n_q + n)*dv + d);
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_fa_kqv_direct_reduce(
)"
R"(        global const float * part,
)"
R"(        global       float * dst,
)"
R"(        int                  n_elem,
)"
R"(        int                  n_split
)"
R"() {
)"
R"(    const int i = get_global_id(0);
)"
R"(    if (i >= n_elem) {
)"
R"(        return;
)"
R"(    }
)"
R"(    float s = 0.0f;
)"
R"(    for (int k = 0; k < n_split; ++k) {
)"
R"(        s += part[(size_t)k*n_elem + i];
)"
R"(    }
)"
R"(    dst[i] = s;
)"
R"(}
)"
