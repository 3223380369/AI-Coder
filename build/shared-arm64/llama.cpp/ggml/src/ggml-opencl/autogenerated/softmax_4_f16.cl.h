R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(#ifdef cl_intel_subgroups
)"
R"(#pragma OPENCL EXTENSION cl_intel_subgroups : enable
)"
R"(#else
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(#endif
)"
R"(
)"
R"(#ifdef cl_intel_required_subgroup_size
)"
R"(#pragma OPENCL EXTENSION cl_intel_required_subgroup_size : enable
)"
R"(#define INTEL_GPU 1
)"
R"(#define REQD_SUBGROUP_SIZE_16 __attribute__((intel_reqd_sub_group_size(16)))
)"
R"(#define REQD_SUBGROUP_SIZE_32 __attribute__((intel_reqd_sub_group_size(32)))
)"
R"(#elif defined(cl_qcom_reqd_sub_group_size)
)"
R"(#pragma OPENCL EXTENSION cl_qcom_reqd_sub_group_size : enable
)"
R"(#define ADRENO_GPU 1
)"
R"(#define REQD_SUBGROUP_SIZE_64  __attribute__((qcom_reqd_sub_group_size("half")))
)"
R"(#define REQD_SUBGROUP_SIZE_128 __attribute__((qcom_reqd_sub_group_size("full")))
)"
R"(#endif
)"
R"(
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(kernel void kernel_soft_max_4_f16(
)"
R"(        global char * src0,
)"
R"(        ulong offset0,
)"
R"(        global char * src1,
)"
R"(        ulong offset1,
)"
R"(        global char * src2,
)"
R"(        ulong offset2,
)"
R"(        global char * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne12,
)"
R"(        int ne13,
)"
R"(        ulong nb11,
)"
R"(        ulong nb12,
)"
R"(        ulong nb13,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3,
)"
R"(        float scale,
)"
R"(        float max_bias,
)"
R"(        float m0,
)"
R"(        float m1,
)"
R"(        int n_head_log2
)"
R"() {
)"
R"(    src0 = src0 + offset0;
)"
R"(    src1 = src1 + offset1;
)"
R"(    src2 = src2 + offset2;
)"
R"(    dst  = dst  + offsetd;
)"
R"(
)"
R"(    int i03 = get_group_id(2);
)"
R"(    int i02 = get_group_id(1);
)"
R"(    int i01 = get_group_id(0);
)"
R"(
)"
R"(    int i13 = i03%ne13;
)"
R"(    int i12 = i02%ne12;
)"
R"(    int i11 = i01;
)"
R"(
)"
R"(    global float4 * psrc4 = (global float4 *)(src0 + i01*nb01 + i02*nb02 + i03*nb03);
)"
R"(    global half4  * pmask = src1 != src0 ? (global half4 *)(src1 + i11*nb11 + i12*nb12 + i13*nb13) : 0;
)"
R"(    global float  * psrc2 = src2 != src0 ? (global float *)(src2) : 0;
)"
R"(    global float4 * pdst4 = (global float4 *)(dst  + i01*nb1 + i02*nb2 + i03*nb3);
)"
R"(
)"
R"(    float slope = 1.0f;
)"
R"(
)"
R"(    // ALiBi
)"
R"(    if (max_bias > 0.0f) {
)"
R"(        int h = i02;
)"
R"(
)"
R"(        float base = h < n_head_log2 ? m0 : m1;
)"
R"(        int   exp  = h < n_head_log2 ? h + 1 : 2*(h - n_head_log2) + 1;
)"
R"(
)"
R"(        slope = pow(base, exp);
)"
R"(    }
)"
R"(
)"
R"(    // parallel max
)"
R"(    float4 lmax4 = psrc2 ? psrc2[i02] : -INFINITY;
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00/4; i00 += get_local_size(0)) {
)"
R"(        lmax4 = fmax(lmax4, psrc4[i00]*scale + slope*(pmask ? convert_float4(pmask[i00]) : 0.0f));
)"
R"(    }
)"
R"(    float lmax = fmax(fmax(lmax4.s0, lmax4.s1), fmax(lmax4.s2, lmax4.s3));
)"
R"(
)"
R"(    const float max = sub_group_reduce_max(lmax);
)"
R"(
)"
R"(    // parallel sum
)"
R"(    float4 lsum4 = 0.0f;
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00/4; i00 += get_local_size(0)) {
)"
R"(        const float4 exp_psrc4 = exp((psrc4[i00]*scale + slope*(pmask ? convert_float4(pmask[i00]) : 0.0f)) - max);
)"
R"(        lsum4 += exp_psrc4;
)"
R"(        pdst4[i00] = exp_psrc4;
)"
R"(    }
)"
R"(    float lsum = lsum4.s0 + lsum4.s1 + lsum4.s2 + lsum4.s3;
)"
R"(
)"
R"(    float sum = sub_group_reduce_add(lsum);
)"
R"(
)"
R"(    if (psrc2) {
)"
R"(        sum += exp(psrc2[i02] - max);
)"
R"(    }
)"
R"(
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00/4; i00 += get_local_size(0)) {
)"
R"(        pdst4[i00] /= sum;
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(// Same as kernel_soft_max_4_f16, but leaves exp(x - max) in dst and writes the row sum to psums.
)"
R"(// The decomposed flash attention applies 1/sum to the KQV result, which is much smaller than P.
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(kernel void kernel_fa_decompose_soft_max_4_f16(
)"
R"(        global char * src0,
)"
R"(        ulong offset0,
)"
R"(        global char * src1,
)"
R"(        ulong offset1,
)"
R"(        global char * src2,
)"
R"(        ulong offset2,
)"
R"(        global char * dst,
)"
R"(        ulong offsetd,
)"
R"(        global char * psums,
)"
R"(        ulong offset_sums,
)"
R"(        int ne00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne12,
)"
R"(        int ne13,
)"
R"(        ulong nb11,
)"
R"(        ulong nb12,
)"
R"(        ulong nb13,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3,
)"
R"(        float scale,
)"
R"(        float max_bias,
)"
R"(        float m0,
)"
R"(        float m1,
)"
R"(        int n_head_log2
)"
R"() {
)"
R"(    src0 = src0 + offset0;
)"
R"(    src1 = src1 + offset1;
)"
R"(    src2 = src2 + offset2;
)"
R"(    dst  = dst  + offsetd;
)"
R"(
)"
R"(    int i03 = get_group_id(2);
)"
R"(    int i02 = get_group_id(1);
)"
R"(    int i01 = get_group_id(0);
)"
R"(
)"
R"(    int i13 = i03%ne13;
)"
R"(    int i12 = i02%ne12;
)"
R"(    int i11 = i01;
)"
R"(
)"
R"(    global float4 * psrc4 = (global float4 *)(src0 + i01*nb01 + i02*nb02 + i03*nb03);
)"
R"(    global half4  * pmask = src1 != src0 ? (global half4 *)(src1 + i11*nb11 + i12*nb12 + i13*nb13) : 0;
)"
R"(    global float  * psrc2 = src2 != src0 ? (global float *)(src2) : 0;
)"
R"(    global float4 * pdst4 = (global float4 *)(dst  + i01*nb1 + i02*nb2 + i03*nb3);
)"
R"(
)"
R"(    float slope = 1.0f;
)"
R"(
)"
R"(    // ALiBi
)"
R"(    if (max_bias > 0.0f) {
)"
R"(        int h = i02;
)"
R"(
)"
R"(        float base = h < n_head_log2 ? m0 : m1;
)"
R"(        int   exp  = h < n_head_log2 ? h + 1 : 2*(h - n_head_log2) + 1;
)"
R"(
)"
R"(        slope = pow(base, exp);
)"
R"(    }
)"
R"(
)"
R"(    // parallel max
)"
R"(    float4 lmax4 = psrc2 ? psrc2[i02] : -INFINITY;
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00/4; i00 += get_local_size(0)) {
)"
R"(        lmax4 = fmax(lmax4, psrc4[i00]*scale + slope*(pmask ? convert_float4(pmask[i00]) : 0.0f));
)"
R"(    }
)"
R"(    float lmax = fmax(fmax(lmax4.s0, lmax4.s1), fmax(lmax4.s2, lmax4.s3));
)"
R"(
)"
R"(    float max = sub_group_reduce_max(lmax);
)"
R"(    // Avoid -inf - (-inf) for fully masked rows.
)"
R"(    if (max == -INFINITY) {
)"
R"(        max = 0.0f;
)"
R"(    }
)"
R"(
)"
R"(    // parallel sum
)"
R"(    float4 lsum4 = 0.0f;
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00/4; i00 += get_local_size(0)) {
)"
R"(        const float4 exp_psrc4 = exp((psrc4[i00]*scale + slope*(pmask ? convert_float4(pmask[i00]) : 0.0f)) - max);
)"
R"(        lsum4 += exp_psrc4;
)"
R"(        pdst4[i00] = exp_psrc4;
)"
R"(    }
)"
R"(    float lsum = lsum4.s0 + lsum4.s1 + lsum4.s2 + lsum4.s3;
)"
R"(
)"
R"(    float sum = sub_group_reduce_add(lsum);
)"
R"(
)"
R"(    if (psrc2) {
)"
R"(        sum += exp(psrc2[i02] - max);
)"
R"(    }
)"
R"(
)"
R"(    if (get_local_id(0) == 0) {
)"
R"(        global float * sums = (global float *)(psums + offset_sums);
)"
R"(        sums[(i03*get_num_groups(1) + i02)*get_num_groups(0) + i01] = sum;
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(// out[:, n, h] *= 1/sums[h*ne1 + n], out is [dv, ne1, n_head] contiguous.
)"
R"(kernel void kernel_fa_decompose_scale_rows_f32(
)"
R"(        global char * dst,
)"
R"(        ulong offsetd,
)"
R"(        global char * psums,
)"
R"(        ulong offset_sums,
)"
R"(        int dv,
)"
R"(        int ne1
)"
R"() {
)"
R"(    global float * out  = (global float *)(dst + offsetd);
)"
R"(    global float * sums = (global float *)(psums + offset_sums);
)"
R"(
)"
R"(    const int n = get_group_id(0);
)"
R"(    const int h = get_group_id(1);
)"
R"(
)"
R"(    const float s = sums[h*ne1 + n];
)"
R"(    const float r = s > 0.0f ? 1.0f/s : 0.0f;
)"
R"(
)"
R"(    global float * row = out + ((size_t)h*ne1 + n)*dv;
)"
R"(    for (int i = get_local_id(0); i < dv; i += get_local_size(0)) {
)"
R"(        row[i] *= r;
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(// Merge the P8 block maxima and sums into F32 block scales and row sums.
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(kernel void kernel_fa_p8_fixup(
)"
R"(        global float * bmax,
)"
R"(        global float * bsum,
)"
R"(        global float * dp,
)"
R"(        global float * psums,
)"
R"(        global char  * sinks,
)"
R"(        ulong offset_sinks,
)"
R"(        int has_sinks,
)"
R"(        int nblk,
)"
R"(        int row_blk,                // blocks per row of bmax/bsum/dp (the padded pitch), >= nblk
)"
R"(        int N,
)"
R"(        int use_quantized_v         // mark mixed blocks in dp for the S8 V kernel
)"
R"() {
)"
R"(    const int n    = get_group_id(0);
)"
R"(    const int head = get_group_id(1);
)"
R"(    const uint row = (uint)head*(uint)N + (uint)n;
)"
R"(    global float * bm = bmax + (size_t)row*row_blk;
)"
R"(    global float * bs = bsum + (size_t)row*row_blk;
)"
R"(    global float * dr = dp   + (size_t)row*row_blk;
)"
R"(
)"
R"(    float lmax = -INFINITY;
)"
R"(    for (int b = get_local_id(0); b < nblk; b += get_local_size(0)) {
)"
R"(        lmax = fmax(lmax, bm[b]);
)"
R"(    }
)"
R"(    float rowmax = sub_group_reduce_max(lmax);
)"
R"(    float sink = 0.0f;
)"
R"(    if (has_sinks) {
)"
R"(        sink = ((global float *)(sinks + offset_sinks))[head];
)"
R"(        rowmax = fmax(rowmax, sink);
)"
R"(    }
)"
R"(
)"
R"(    float lsum = 0.0f;
)"
R"(    int first_partial = nblk;
)"
R"(    int last_partial = -1;
)"
R"(    int n_partial = 0;
)"
R"(    for (int b = get_local_id(0); b < nblk; b += get_local_size(0)) {
)"
R"(        const float m = bm[b];
)"
R"(        const float s = bs[b];
)"
R"(        // Use a finite sentinel: -cl-finite-math-only can remove infinity checks.
)"
R"(        const float f = (m > -1.0e30f && rowmax > -1.0e30f) ? exp(m - rowmax) : 0.0f;
)"
R"(        float sc = f / 255.0f;
)"
R"(        // The KQ kernel negates the sum of blocks with both visible and masked entries.
)"
R"(        // Their masked V could set the S8 scale, so the KQV kernel uses the F16 V there.
)"
R"(        if (use_quantized_v && s < 0.0f && sc > 0.0f) {
)"
R"(            sc = -sc;
)"
R"(            first_partial = min(first_partial, b);
)"
R"(            last_partial = b;
)"
R"(            n_partial++;
)"
R"(        }
)"
R"(        dr[b] = sc;
)"
R"(        lsum += fabs(s)*f;
)"
R"(    }
)"
R"(    if (use_quantized_v) {
)"
R"(        first_partial = sub_group_reduce_min(first_partial);
)"
R"(        last_partial = sub_group_reduce_max(last_partial);
)"
R"(        n_partial = sub_group_reduce_add(n_partial);
)"
R"(        if (get_local_id(0) == 0) {
)"
R"(            // The KV pitch reserves at least two extra block scales per row.
)"
R"(            // A negative first block (-1 - first) means more mixed blocks lie between first and last.
)"
R"(            const int first = n_partial > 2 ? -1 - first_partial : first_partial;
)"
R"(            vstore2((int2)(first, last_partial), 0, (global int *)(dr + nblk));
)"
R"(        }
)"
R"(    }
)"
R"(    float sum = sub_group_reduce_add(lsum);
)"
R"(    if (has_sinks && rowmax > -1.0e30f) {
)"
R"(        sum += exp(sink - rowmax);
)"
R"(    }
)"
R"(    if (get_local_id(0) == 0) {
)"
R"(        psums[row] = sum;
)"
R"(    }
)"
R"(}
)"
