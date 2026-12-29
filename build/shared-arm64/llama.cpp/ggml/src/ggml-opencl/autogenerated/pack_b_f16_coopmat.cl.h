R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(// Pack B f32 [N][K] into f16 64x16 tiles (column-major, ld 16) at (tn * (K/16) + ks) * 1024.
)"
R"(// Columns >= N are zero. A workgroup (64, 4) packs 64 columns x 64 k.
)"
R"(#define PACK_LDS (64 + 8)
)"
R"(
)"
R"(kernel void kernel_pack_b_f16_coopmat(
)"
R"(        global const char * src1,
)"
R"(        ulong               offset1,
)"
R"(        global half       * dst,
)"
R"(        int                 K,
)"
R"(        int                 N
)"
R"() {
)"
R"(    local half tile[64 * PACK_LDS];
)"
R"(
)"
R"(    const int l  = get_local_id(1) * 64 + get_local_id(0);
)"
R"(    const int tn = get_group_id(0);
)"
R"(    const int kt = get_group_id(1);
)"
R"(    const int k0 = kt * 64;
)"
R"(
)"
R"(    global const float * src = (global const float *)(src1 + offset1);
)"
R"(
)"
R"(    for (int j = 0; j < 4; j++) {
)"
R"(        const int f = j * 256 + l;
)"
R"(        const int r = f >> 4;
)"
R"(        const int c = (f & 15) * 4;
)"
R"(        const int n = tn * 64 + r;
)"
R"(        float4 v = (float4)(0.0f);
)"
R"(        if (n < N && k0 + c < K) {
)"
R"(            v = vload4(0, src + (ulong)n * K + k0 + c);
)"
R"(        }
)"
R"(        vstore_half4(v, 0, tile + r * PACK_LDS + c);
)"
R"(    }
)"
R"(
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    global half * out = dst + ((ulong)tn * (K / 16) + kt * 4) * 1024;
)"
R"(    for (int j = 0; j < 2; j++) {
)"
R"(        const int q  = j * 256 + l;
)"
R"(        const int ks = q >> 7;
)"
R"(        const int n  = (q >> 1) & 63;
)"
R"(        const int h  = q & 1;
)"
R"(        if (kt * 4 + ks < K / 16) {
)"
R"(            half8 v = vload8(0, tile + n * PACK_LDS + ks * 16 + h * 8);
)"
R"(            vstore8(v, 0, out + q * 8);
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
