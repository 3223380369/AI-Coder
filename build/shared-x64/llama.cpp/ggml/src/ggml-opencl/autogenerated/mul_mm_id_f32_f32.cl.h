R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(#define BM 64
)"
R"(#define BN 32
)"
R"(#define BK 16
)"
R"(#define TM 4
)"
R"(#define TN 4
)"
R"(
)"
R"(kernel void kernel_mul_mm_id_f32_f32(
)"
R"(        global const char * src0, ulong offset0,
)"
R"(        global const char * src1, ulong offset1,
)"
R"(        global const int * routes,
)"
R"(        global const ushort * experts,
)"
R"(        global const int * total_tiles,
)"
R"(        global char * dst, ulong offsetd,
)"
R"(        int ncols, int nrows, int ne11, int nused, int src0_f16,
)"
R"(        ulong nb01, ulong nb02, ulong nb11, ulong nb12, ulong nb1, ulong nb2) {
)"
R"(    const int tile = get_group_id(1);
)"
R"(    if (tile >= total_tiles[0]) {
)"
R"(        return;
)"
R"(    }
)"
R"(    const int tid = get_local_id(0);
)"
R"(    const int row = get_group_id(0)*BM;
)"
R"(    const int mr = tid % (BM/TM)*TM;
)"
R"(    const int nr = tid / (BM/TM)*TN;
)"
R"(    src0 += offset0 + experts[tile]*nb02;
)"
R"(    src1 += offset1;
)"
R"(    dst += offsetd;
)"
R"(    local float a[BM*BK];
)"
R"(    local float b[BN*BK];
)"
R"(    float sums[TM*TN] = {0.0f};
)"
R"(
)"
R"(    for (int base = 0; base < ncols; base += BK) {
)"
R"(        for (int i = tid; i < BM*BK/4; i += 128) {
)"
R"(            const int r = i/(BK/4);
)"
R"(            const int k = base + i%(BK/4)*4;
)"
R"(            float4 value = 0.0f;
)"
R"(            if (row + r < nrows && k + 3 < ncols) {
)"
R"(                global const char * arow = src0 + (row + r)*nb01;
)"
R"(                value = src0_f16 ? convert_float4(vload4(0, (global const half *) arow + k)) : vload4(0, (global const float *) arow + k);
)"
R"(            } else if (row + r < nrows) {
)"
R"(                float tail[4] = {0.0f};
)"
R"(                for (int j = 0; j < 4 && k + j < ncols; ++j) {
)"
R"(                    global const char * arow = src0 + (row + r)*nb01;
)"
R"(                    tail[j] = src0_f16 ? (float) ((global const half *) arow)[k + j] : ((global const float *) arow)[k + j];
)"
R"(                }
)"
R"(                value = (float4) (tail[0], tail[1], tail[2], tail[3]);
)"
R"(            }
)"
R"(            a[(i%(BK/4)*4 + 0)*BM + r] = value.s0;
)"
R"(            a[(i%(BK/4)*4 + 1)*BM + r] = value.s1;
)"
R"(            a[(i%(BK/4)*4 + 2)*BM + r] = value.s2;
)"
R"(            a[(i%(BK/4)*4 + 3)*BM + r] = value.s3;
)"
R"(        }
)"
R"(        for (int i = tid; i < BN*BK/4; i += 128) {
)"
R"(            const int route = routes[tile*BN + i/(BK/4)];
)"
R"(            const int k = base + i%(BK/4)*4;
)"
R"(            float4 value = 0.0f;
)"
R"(            if (route >= 0) {
)"
R"(                global const float * brow = (global const float *) (src1 + (route%nused%ne11)*nb11 + (route/nused)*nb12);
)"
R"(                if (k + 3 < ncols) {
)"
R"(                    value = vload4(0, brow + k);
)"
R"(                } else {
)"
R"(                    float tail[4] = {0.0f};
)"
R"(                    for (int j = 0; j < 4 && k + j < ncols; ++j) {
)"
R"(                        tail[j] = brow[k + j];
)"
R"(                    }
)"
R"(                    value = (float4) (tail[0], tail[1], tail[2], tail[3]);
)"
R"(                }
)"
R"(            }
)"
R"(            b[(i%(BK/4)*4 + 0)*BN + i/(BK/4)] = value.s0;
)"
R"(            b[(i%(BK/4)*4 + 1)*BN + i/(BK/4)] = value.s1;
)"
R"(            b[(i%(BK/4)*4 + 2)*BN + i/(BK/4)] = value.s2;
)"
R"(            b[(i%(BK/4)*4 + 3)*BN + i/(BK/4)] = value.s3;
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        #pragma unroll
)"
R"(        for (int k = 0; k < BK; ++k) {
)"
R"(            #pragma unroll
)"
R"(            for (int n = 0; n < TN; ++n) {
)"
R"(                const float bv = b[k*BN + nr + n];
)"
R"(                #pragma unroll
)"
R"(                for (int m = 0; m < TM; ++m) {
)"
R"(                    sums[n*TM + m] = mad(a[k*BM + mr + m], bv, sums[n*TM + m]);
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
R"(    for (int n = 0; n < TN; ++n) {
)"
R"(        const int route = routes[tile*BN + nr + n];
)"
R"(        if (route >= 0) {
)"
R"(            global float * out = (global float *) (dst + (route%nused)*nb1 + (route/nused)*nb2);
)"
R"(            for (int m = 0; m < TM && row + mr + m < nrows; ++m) {
)"
R"(                out[row + mr + m] = sums[n*TM + m];
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
