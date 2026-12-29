R"(// Integer storage preserves the mask bits without FP16 conversion.
)"
R"(#if MASK_F16
)"
R"(#define MASK_T ushort
)"
R"(#define MASK_V ushort8
)"
R"(#define MASK_NV 8
)"
R"(#define MASK_NINF 0xfc00
)"
R"(#define MASK_STORE vstore8
)"
R"(#else
)"
R"(#define MASK_T uint
)"
R"(#define MASK_V uint4
)"
R"(#define MASK_NV 4
)"
R"(#define MASK_NINF 0xff800000u
)"
R"(#define MASK_STORE vstore4
)"
R"(#endif
)"
R"(
)"
R"(kernel void kernel_top_k_mask_fill(
)"
R"(        global char * dst,
)"
R"(        ulong         offsetd,
)"
R"(        ulong         n
)"
R"() {
)"
R"(    global MASK_T * out = (global MASK_T *) (dst + offsetd);
)"
R"(    const ulong c = get_global_id(0)*MASK_NV;
)"
R"(    if (c + MASK_NV <= n) {
)"
R"(        MASK_STORE((MASK_V) (MASK_NINF), 0, out + c);
)"
R"(    } else {
)"
R"(        for (ulong j = c; j < n; ++j) {
)"
R"(            out[j] = MASK_NINF;
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_top_k_mask(
)"
R"(        global const char * mask,
)"
R"(        ulong               offsetm,
)"
R"(        global const char * top_k,
)"
R"(        ulong               offsetk,
)"
R"(        global const char * score,
)"
R"(        ulong               offsets,
)"
R"(        global const char * blocks,
)"
R"(        ulong               offsetb,
)"
R"(        global const char * extra,
)"
R"(        ulong               offsete,
)"
R"(        global       char * dst,
)"
R"(        ulong               offsetd,
)"
R"(        ulong nem0,
)"
R"(        ulong nem1,
)"
R"(        ulong nem2,
)"
R"(        ulong nem3,
)"
R"(        ulong nbm1,
)"
R"(        ulong nbm2,
)"
R"(        ulong nbm3,
)"
R"(        ulong nek0,
)"
R"(        ulong nbk0,
)"
R"(        ulong nbk1,
)"
R"(        ulong nbk2,
)"
R"(        ulong nbk3,
)"
R"(        ulong nes0,
)"
R"(        ulong nbs0,
)"
R"(        ulong nbs1,
)"
R"(        ulong nbs2,
)"
R"(        ulong nbs3,
)"
R"(        ulong neb0,
)"
R"(        ulong neb1,
)"
R"(        ulong nbb0,
)"
R"(        ulong nbb1,
)"
R"(        ulong nee0,
)"
R"(        ulong nbe0,
)"
R"(        ulong nbe1,
)"
R"(        ulong nbe2,
)"
R"(        ulong nbe3,
)"
R"(        ulong ned1,
)"
R"(        ulong ned2,
)"
R"(        ulong nbd1,
)"
R"(        ulong nbd2,
)"
R"(        ulong nbd3,
)"
R"(        int   fill
)"
R"() {
)"
R"(    const ulong row = get_group_id(1);
)"
R"(    const ulong i1 = row % ned1;
)"
R"(    const ulong i2 = (row / ned1) % ned2;
)"
R"(    const ulong i3 = row / (ned1*ned2);
)"
R"(    const ulong tid = get_local_id(0);
)"
R"(    const ulong nth = get_local_size(0);
)"
R"(    const ulong n_pick = blocks ? neb1 : score ? nes0 : nem0;
)"
R"(
)"
R"(    global const MASK_T * mask_row = (global const MASK_T *) (mask + offsetm
)"
R"(        + (i1 % nem1)*nbm1 + (i2 % nem2)*nbm2 + (i3 % nem3)*nbm3);
)"
R"(    global MASK_T * dst_row = (global MASK_T *) (dst + offsetd + i1*nbd1 + i2*nbd2 + i3*nbd3);
)"
R"(    global const char * top_k_row = top_k + offsetk + i1*nbk1 + i2*nbk2 + i3*nbk3;
)"
R"(
)"
R"(    if (fill) {
)"
R"(        for (ulong c = tid; c < nem0/MASK_NV; c += nth) {
)"
R"(            MASK_STORE((MASK_V) (MASK_NINF), c, dst_row);
)"
R"(        }
)"
R"(        for (ulong c = nem0/MASK_NV*MASK_NV + tid; c < nem0; c += nth) {
)"
R"(            dst_row[c] = MASK_NINF;
)"
R"(        }
)"
R"(        barrier(CLK_GLOBAL_MEM_FENCE);
)"
R"(    }
)"
R"(
)"
R"(    // Repeated cells copy the same mask value, as in the CUDA and Metal kernels.
)"
R"(    for (ulong j = tid; j < nek0 + nee0; j += nth) {
)"
R"(        if (j >= nek0) {
)"
R"(            const int c = *(global const int *) (extra + offsete + (j - nek0)*nbe0 + i1*nbe1 + i2*nbe2 + i3*nbe3);
)"
R"(            if (c >= 0 && (ulong) c < nem0) {
)"
R"(                dst_row[c] = mask_row[c];
)"
R"(            }
)"
R"(            continue;
)"
R"(        }
)"
R"(
)"
R"(        const int p = *(global const int *) (top_k_row + j*nbk0);
)"
R"(        if (p < 0 || (ulong) p >= n_pick) {
)"
R"(            continue;
)"
R"(        }
)"
R"(        if (score && !(*(global const float *) (score + offsets + p*nbs0 + i1*nbs1 + i2*nbs2 + i3*nbs3) > -INFINITY)) {
)"
R"(            continue;
)"
R"(        }
)"
R"(        if (blocks) {
)"
R"(            for (ulong k = 0; k < neb0; ++k) {
)"
R"(                const int c = *(global const int *) (blocks + offsetb + k*nbb0 + p*nbb1);
)"
R"(                if (c >= 0 && (ulong) c < nem0) {
)"
R"(                    dst_row[c] = mask_row[c];
)"
R"(                }
)"
R"(            }
)"
R"(        } else if ((ulong) p < nem0) {
)"
R"(            dst_row[p] = mask_row[p];
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
