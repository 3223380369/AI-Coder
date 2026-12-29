R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(// Quantize a contiguous K-major [N, K] f32 activation buffer (K contiguous) into 32-value Q8_1 SoA blocks.
)"
R"(// Store int8 quants, per-block scale d, and scaled sum s = d * sum(qs); one work-item handles each block.
)"
R"(__kernel void kernel_quant_a_q8_1(
)"
R"(        __global const float * src,   // [N * K]
)"
R"(        __global       char  * qa,    // [N * K]
)"
R"(        __global       half  * da,    // [N * (K/32)]
)"
R"(        __global       half  * sa,    // [N * (K/32)]
)"
R"(        int total_blocks              // N * (K/32)
)"
R"() {
)"
R"(    const int blk = get_global_id(0);
)"
R"(    if (blk >= total_blocks) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const int base = blk * 32;
)"
R"(
)"
R"(    float v[32];
)"
R"(    float amax = 0.0f;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 32; ++i) {
)"
R"(        v[i] = src[base + i];
)"
R"(        amax = fmax(amax, fabs(v[i]));
)"
R"(    }
)"
R"(
)"
R"(    const float d  = amax / 127.0f;
)"
R"(    const float id = (amax > 0.0f) ? (127.0f / amax) : 0.0f;
)"
R"(
)"
R"(    int sum = 0;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 32; ++i) {
)"
R"(        const int q = (int)rint(v[i] * id);
)"
R"(        qa[base + i] = (char)q;
)"
R"(        sum += q;
)"
R"(    }
)"
R"(
)"
R"(    da[blk] = (half)d;
)"
R"(    sa[blk] = (half)(d * (float)sum);
)"
R"(}
)"
R"(
)"
R"(inline int4 quant_b_a7_q8(float4 v, int lid, __local float * red, float * d) {
)"
R"(    const float4 a = fabs(v);
)"
R"(    red[lid] = fmax(fmax(a.x, a.y), fmax(a.z, a.w));
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    float amax = 0.0f;
)"
R"(    for (int i = 0; i < 8; ++i) {
)"
R"(        amax = fmax(amax, red[(lid & ~7) + i]);
)"
R"(    }
)"
R"(    *d = amax / 127.0f;
)"
R"(    const float id = (amax > 0.0f) ? (127.0f / amax) : 0.0f;
)"
R"(    return convert_int4(rint(v * id));
)"
R"(}
)"
R"(
)"
R"(inline int quant_b_a7_sum(int4 q, int lid, int n, __local int * rsum) {
)"
R"(    rsum[lid] = q.x + q.y + q.z + q.w;
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    int sum = 0;
)"
R"(    for (int i = 0; i < n; ++i) {
)"
R"(        sum += rsum[(lid & ~(n - 1)) + i];
)"
R"(    }
)"
R"(    return sum;
)"
R"(}
)"
R"(
)"
R"(__kernel void kernel_quant_b_q8_1_dp4a_a7(
)"
R"(        __global const char * src,
)"
R"(        ulong                 offset,
)"
R"(        __global       uint * qb,
)"
R"(        int N,
)"
R"(        int nb,
)"
R"(        ulong nb11,
)"
R"(        int tile_words,
)"
R"(        int order,
)"
R"(        int bias
)"
R"() {
)"
R"(    __local float red[256];
)"
R"(    __local int   rsum[256];
)"
R"(    const int lid = get_local_id(0);
)"
R"(    const int nn  = lid >> 3;
)"
R"(    const int w   = lid & 7;
)"
R"(    const int b   = get_group_id(1);
)"
R"(    const int t   = get_group_id(2);
)"
R"(    const int n   = t * 32 + nn;
)"
R"(    __global uint * tile = qb + ((size_t)t * nb + b) * tile_words;
)"
R"(
)"
R"(    float4 v = (float4)(0.0f);
)"
R"(    if (n < N) {
)"
R"(        __global const float * p = (__global const float *)(src + offset + (ulong)n * nb11) + b * 32;
)"
R"(        if (order == 0) {
)"
R"(            const float8 v8 = vload8(w & 3, p);
)"
R"(            v = (w & 4) ? v8.s1357 : v8.s0246;
)"
R"(        } else if (order == 1) {
)"
R"(            v = vload4(w, p);
)"
R"(        } else {
)"
R"(            p += 16 * (w >> 2) + (w & 3);
)"
R"(            v = (float4)(p[0], p[8], p[4], p[12]);
)"
R"(        }
)"
R"(    }
)"
R"(    float d;
)"
R"(    const int4 q = quant_b_a7_q8(v, lid, red, &d);
)"
R"(    tile[w * 32 + nn] = as_uint(convert_char4(q));
)"
R"(    const int group = (order == 2) ? 4 : 8;
)"
R"(    const int sum   = quant_b_a7_sum(q, lid, group, rsum);
)"
R"(    if ((w & (group - 1)) == 0) {
)"
R"(        tile[288 + 8 * w + nn] = bias ? (uint)(0x4B400000 - bias * sum) : as_uint(d * (float)sum);
)"
R"(        if (w == 0) {
)"
R"(            tile[256 + nn] = as_uint(d);
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
