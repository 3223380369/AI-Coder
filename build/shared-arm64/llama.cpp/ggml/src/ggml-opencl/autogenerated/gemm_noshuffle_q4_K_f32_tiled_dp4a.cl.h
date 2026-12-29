R"(// DP4A GEMM for the canonical 64-row Q4_K layout.
)"
R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#ifdef cl_khr_integer_dot_product
)"
R"(#pragma OPENCL EXTENSION cl_khr_integer_dot_product : enable
)"
R"(#endif
)"
R"(
)"
R"(#ifdef cl_qcom_reqd_sub_group_size
)"
R"(#pragma OPENCL EXTENSION cl_qcom_reqd_sub_group_size : enable
)"
R"(#define ADRENO_GPU 1
)"
R"(#define REQD_SUBGROUP_SIZE_64 __attribute__((qcom_reqd_sub_group_size("half")))
)"
R"(#endif
)"
R"(
)"
R"(#define QK_K       256
)"
R"(#define TILE_ROWS  64
)"
R"(#define NTILES     4
)"
R"(#define BN_DP      8
)"
R"(#define WG_THREADS (NTILES * TILE_ROWS)
)"
R"(
)"
R"(inline void q4k_scale_min(int j, __global const uchar * q, uchar * d, uchar * m) {
)"
R"(    if (j < 4) {
)"
R"(        *d = q[j]   & 0x3F;
)"
R"(        *m = q[j+4] & 0x3F;
)"
R"(    } else {
)"
R"(        *d = (q[j+4] & 0x0F) | ((q[j-4] & 0xC0) >> 2);
)"
R"(        *m = ((q[j+4] >> 4) & 0x0F) | ((q[j] & 0xC0) >> 2);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(// dp4a GEMM over the tiled q4_K layout (ne1 > 1) with a q8_1 activation; per 32-element sub-block:
)"
R"(//   acc += d*sd*qad*dp4a(q, qa) - dm*sm*qas
)"
R"(#if defined(ADRENO_GPU)
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(kernel void kernel_gemm_noshuffle_q4_K_f32_tiled_dp4a(
)"
R"(    __global uint4 * src0_q,
)"
R"(    __global half  * src0_d,
)"
R"(    __global half  * src0_dm,
)"
R"(    __global uchar * src0_s,
)"
R"(    __global uint  * qa,        // q8_1 int8 activation, 4/uint  [ne11][ne00/4]
)"
R"(    __global half  * qad,       // q8_1 per-32-block scale       [ne11][ne00/32]
)"
R"(    __global half  * qas,       // q8_1 per-32-block sum (qad*Sum)[ne11][ne00/32]
)"
R"(    global float * dst,
)"
R"(    ulong offsetd,
)"
R"(    int ne00,
)"
R"(    int ne01,
)"
R"(    int ne11
)"
R"() {
)"
R"(    int rit = get_local_id(0);
)"
R"(    int sg  = get_local_id(1);
)"
R"(    int lid = sg * TILE_ROWS + rit;
)"
R"(    int row = get_group_id(0) * WG_THREADS + lid;
)"
R"(    int rt  = row / TILE_ROWS;
)"
R"(    int col0 = get_global_id(2) * BN_DP;
)"
R"(    int nb  = ne00 / QK_K;
)"
R"(    int qcs = ne00 / 4;
)"
R"(    int dcs = ne00 / 32;
)"
R"(
)"
R"(    const bool row_ok = row < ne01;
)"
R"(    __local uint sh_qa[BN_DP * 64];
)"
R"(    __local half sh_qad[BN_DP * 8];
)"
R"(    __local half sh_qas[BN_DP * 8];
)"
R"(
)"
R"(    float acc[BN_DP];
)"
R"(    #pragma unroll
)"
R"(    for (int j = 0; j < BN_DP; ++j) acc[j] = 0.0f;
)"
R"(
)"
R"(    for (int sb = 0; sb < nb; ++sb) {
)"
R"(        for (int p = lid; p < BN_DP * 64; p += WG_THREADS) {
)"
R"(            int j = p >> 6, u = p & 63, c = col0 + j;
)"
R"(            sh_qa[p] = (c < ne11) ? qa[c * qcs + sb * 64 + u] : 0u;
)"
R"(        }
)"
R"(        for (int p = lid; p < BN_DP * 8; p += WG_THREADS) {
)"
R"(            int j = p >> 3, b = p & 7, c = col0 + j;
)"
R"(            sh_qad[p] = (c < ne11) ? qad[c * dcs + sb * 8 + b] : (half)0;
)"
R"(            sh_qas[p] = (c < ne11) ? qas[c * dcs + sb * 8 + b] : (half)0;
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(        if (row_ok) {
)"
R"(            int tile_blk = rt * nb + sb;
)"
R"(            float dval  = (float)src0_d [tile_blk * TILE_ROWS + rit];
)"
R"(            float dmval = (float)src0_dm[tile_blk * TILE_ROWS + rit];
)"
R"(            __global uchar * sc = src0_s + (tile_blk * TILE_ROWS + rit) * 12;
)"
R"(
)"
R"(            uint q[32];
)"
R"(            #pragma unroll
)"
R"(            for (int g = 0; g < 8; ++g) {
)"
R"(                uint4 v = src0_q[(tile_blk * 8 + g) * TILE_ROWS + rit];
)"
R"(                q[g*4+0] = v.x; q[g*4+1] = v.y; q[g*4+2] = v.z; q[g*4+3] = v.w;
)"
R"(            }
)"
R"(
)"
R"(            for (int is = 0; is < 8; ++is) {
)"
R"(                uchar sd, sm;
)"
R"(                q4k_scale_min(is, sc, &sd, &sm);
)"
R"(                float scl = dval * (float)sd, mnv = dmval * (float)sm;
)"
R"(
)"
R"(                uint cw[8];
)"
R"(                #pragma unroll
)"
R"(                for (int t = 0; t < 8; ++t) {
)"
R"(                    uint pk = 0;
)"
R"(                    #pragma unroll
)"
R"(                    for (int u = 0; u < 4; ++u) {
)"
R"(                        int e = is * 32 + t * 4 + u;
)"
R"(                        uint code = (q[e >> 3] >> ((e & 7) * 4)) & 0xF;
)"
R"(                        pk |= (code & 0xFF) << (u * 8);
)"
R"(                    }
)"
R"(                    cw[t] = pk;
)"
R"(                }
)"
R"(                #pragma unroll
)"
R"(                for (int j = 0; j < BN_DP; ++j) {
)"
R"(                    __local uint * a = sh_qa + j * 64 + is * 8;
)"
R"(                    int raw = 0;
)"
R"(                    #pragma unroll
)"
R"(                    for (int t = 0; t < 8; ++t) raw = dot_acc_sat_4x8packed_ss_int(cw[t], a[t], raw);
)"
R"(                    acc[j] += scl * (float)sh_qad[j*8 + is] * (float)raw
)"
R"(                            - mnv * (float)sh_qas[j*8 + is];
)"
R"(                }
)"
R"(            }
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    }
)"
R"(
)"
R"(    if (row_ok) {
)"
R"(        dst = (global float*)((global char*)dst + offsetd);
)"
R"(        #pragma unroll
)"
R"(        for (int j = 0; j < BN_DP; ++j) {
)"
R"(            int c = col0 + j;
)"
R"(            if (c < ne11) dst[(ulong)c * ne01 + row] = acc[j];
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
