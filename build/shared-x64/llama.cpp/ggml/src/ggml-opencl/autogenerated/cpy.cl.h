R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(//------------------------------------------------------------------------------
)"
R"(// cpy
)"
R"(//------------------------------------------------------------------------------
)"
R"(
)"
R"(// Unflatten dst index once per work item and advance with carry to avoid
)"
R"(// per-element 64-bit div/mod. Use 32-bit division when the index fits
)"
R"(static inline uint4 cpy_dst_idx(ulong n, uint ne0, uint ne1, uint ne2) {
)"
R"(    if (n <= 0xFFFFFFFFul) {
)"
R"(        const uint m  = (uint)n;
)"
R"(        const uint q0 = m / ne0;
)"
R"(        const uint q1 = q0 / ne1;
)"
R"(        const uint q2 = q1 / ne2;
)"
R"(        return (uint4)(m - q0*ne0, q0 - q1*ne1, q1 - q2*ne2, q2);
)"
R"(    }
)"
R"(    const ulong q0 = n / ne0;
)"
R"(    const ulong q1 = q0 / ne1;
)"
R"(    const ulong q2 = q1 / ne2;
)"
R"(    return (uint4)((uint)(n - q0*ne0), (uint)(q0 - q1*ne1), (uint)(q1 - q2*ne2), (uint)q2);
)"
R"(}
)"
R"(
)"
R"(static inline void cpy_dst_next(private uint4 * i, uint step, uint ne0, uint ne1, uint ne2) {
)"
R"(    uint c = i->s0 + step;
)"
R"(    if (c < ne0) { i->s0 = c; return; }
)"
R"(    uint q = c / ne0; i->s0 = c - q*ne0;
)"
R"(    c = i->s1 + q;
)"
R"(    if (c < ne1) { i->s1 = c; return; }
)"
R"(    q = c / ne1; i->s1 = c - q*ne1;
)"
R"(    c = i->s2 + q;
)"
R"(    if (c < ne2) { i->s2 = c; return; }
)"
R"(    q = c / ne2; i->s2 = c - q*ne2;
)"
R"(    i->s3 += q;
)"
R"(}
)"
R"(
)"
R"(static inline ulong cpy_dst_off(uint4 i, ulong nb0, ulong nb1, ulong nb2, ulong nb3) {
)"
R"(    return (ulong)i.s0*nb0 + (ulong)i.s1*nb1 + (ulong)i.s2*nb2 + (ulong)i.s3*nb3;
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_cpy_f16_f16(
)"
R"(        global half * src0,
)"
R"(        ulong offset0,
)"
R"(        global half * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        int ne03,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int ne2,
)"
R"(        int ne3,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(    src0 = (global half*)((global char*)src0 + offset0);
)"
R"(    dst = (global half*)((global char*)dst + offsetd);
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
R"(    uint4 di = cpy_dst_idx((((ulong)i03 * ne02 + i02) * ne01 + i01) * ne00 + get_local_id(0), ne0, ne1, ne2);
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00; i00 += get_local_size(0)) {
)"
R"(        global const half * src = (global half *)((global char *) src0 + i03*nb03 + i02*nb02 + i01*nb01 + i00*nb00);
)"
R"(        global half * out = (global half *)((global char *) dst + cpy_dst_off(di, nb0, nb1, nb2, nb3));
)"
R"(        out[0] = src[0];
)"
R"(        cpy_dst_next(&di, get_local_size(0), ne0, ne1, ne2);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_cpy_f16_f32(
)"
R"(        global half * src0,
)"
R"(        ulong offset0,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        int ne03,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int ne2,
)"
R"(        int ne3,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(
)"
R"(    src0 = (global half*)((global char*)src0 + offset0);
)"
R"(    dst = (global float*)((global char*)dst + offsetd);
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
R"(    uint4 di = cpy_dst_idx((((ulong)i03 * ne02 + i02) * ne01 + i01) * ne00 + get_local_id(0), ne0, ne1, ne2);
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00; i00 += get_local_size(0)) {
)"
R"(        global const half * src = (global half *)((global char *) src0 + i03*nb03 + i02*nb02 + i01*nb01 + i00*nb00);
)"
R"(        global float * out = (global float *)((global char *) dst + cpy_dst_off(di, nb0, nb1, nb2, nb3));
)"
R"(        out[0] = src[0];
)"
R"(        cpy_dst_next(&di, get_local_size(0), ne0, ne1, ne2);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_cpy_f32_f16(
)"
R"(        global float * src0,
)"
R"(        ulong offset0,
)"
R"(        global half * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        int ne03,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int ne2,
)"
R"(        int ne3,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(    src0 = (global float*)((global char*)src0 + offset0);
)"
R"(    dst = (global half*)((global char*)dst + offsetd);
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
R"(    uint4 di = cpy_dst_idx((((ulong)i03 * ne02 + i02) * ne01 + i01) * ne00 + get_local_id(0), ne0, ne1, ne2);
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00; i00 += get_local_size(0)) {
)"
R"(        global const float * src = (global float *)((global char *) src0 + i03*nb03 + i02*nb02 + i01*nb01 + i00*nb00);
)"
R"(        global half * out = (global half *)((global char *) dst + cpy_dst_off(di, nb0, nb1, nb2, nb3));
)"
R"(        out[0] = src[0];
)"
R"(        cpy_dst_next(&di, get_local_size(0), ne0, ne1, ne2);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_cpy_f32_f32(
)"
R"(        global float * src0,
)"
R"(        ulong offset0,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        int ne03,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int ne2,
)"
R"(        int ne3,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(    src0 = (global float*)((global char*)src0 + offset0);
)"
R"(    dst = (global float*)((global char*)dst + offsetd);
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
R"(    uint4 di = cpy_dst_idx((((ulong)i03 * ne02 + i02) * ne01 + i01) * ne00 + get_local_id(0), ne0, ne1, ne2);
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00; i00 += get_local_size(0)) {
)"
R"(        global const float * src = (global float *)((global char *) src0 + i03*nb03 + i02*nb02 + i01*nb01 + i00*nb00);
)"
R"(        global float * out = (global float *)((global char *) dst + cpy_dst_off(di, nb0, nb1, nb2, nb3));
)"
R"(        out[0] = src[0];
)"
R"(        cpy_dst_next(&di, get_local_size(0), ne0, ne1, ne2);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(#ifndef GGML_CL_NO_CPY_PACK
)"
R"(kernel void kernel_cpy_f32_f32_pack(
)"
R"(        global float * src0,
)"
R"(        ulong offset0,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        int ne03,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int ne2,
)"
R"(        int ne3,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(    src0 = (global float*)((global char*)src0 + offset0);
)"
R"(    dst = (global float*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    int lsz = get_local_size(0);
)"
R"(    int tpr = min(ne00, lsz);          // threads per row
)"
R"(    int rpw = lsz / tpr;               // rows per workgroup
)"
R"(    int lid = get_local_id(0);
)"
R"(    int row = get_group_id(0)*rpw + lid / tpr;
)"
R"(    int lane = lid - (lid / tpr) * tpr;
)"
R"(
)"
R"(    int nrows = ne01*ne02*ne03;
)"
R"(    if (row >= nrows) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    int i01 = row % ne01;
)"
R"(    int t   = row / ne01;
)"
R"(    int i02 = t % ne02;
)"
R"(    int i03 = t / ne02;
)"
R"(
)"
R"(    uint4 di = cpy_dst_idx((ulong)row * ne00 + lane, ne0, ne1, ne2);
)"
R"(    for (int i00 = lane; i00 < ne00; i00 += tpr) {
)"
R"(        global const float * src = (global float *)((global char *) src0 + i03*nb03 + i02*nb02 + i01*nb01 + i00*nb00);
)"
R"(        global float * out = (global float *)((global char *) dst + cpy_dst_off(di, nb0, nb1, nb2, nb3));
)"
R"(        out[0] = src[0];
)"
R"(        cpy_dst_next(&di, tpr, ne0, ne1, ne2);
)"
R"(    }
)"
R"(}
)"
R"(#endif // GGML_CL_NO_CPY_PACK
)"
R"(
)"
R"(kernel void kernel_cpy_i32_i32(
)"
R"(        global int * src0,
)"
R"(        ulong offset0,
)"
R"(        global int * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        int ne03,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int ne2,
)"
R"(        int ne3,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(    src0 = (global int*)((global char*)src0 + offset0);
)"
R"(    dst = (global int*)((global char*)dst + offsetd);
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
R"(    uint4 di = cpy_dst_idx((((ulong)i03 * ne02 + i02) * ne01 + i01) * ne00 + get_local_id(0), ne0, ne1, ne2);
)"
R"(    for (int i00 = get_local_id(0); i00 < ne00; i00 += get_local_size(0)) {
)"
R"(        global const int * src = (global int *)((global char *) src0 + i03*nb03 + i02*nb02 + i01*nb01 + i00*nb00);
)"
R"(        global int * out = (global int *)((global char *) dst + cpy_dst_off(di, nb0, nb1, nb2, nb3));
)"
R"(        out[0] = src[0];
)"
R"(        cpy_dst_next(&di, get_local_size(0), ne0, ne1, ne2);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(// Contiguous f32 copy, one work item per float4 over the whole tensor. The kernels above map
)"
R"(// one workgroup to each row, which leaves a tensor with few long rows on a single compute unit.
)"
R"(// vload4/vstore4 rather than a float4 cast: these buffers carry an arbitrary 4-byte view offset.
)"
R"(kernel void kernel_cpy_f32_f32_flat(
)"
R"(        global float * src0,
)"
R"(        ulong offset0,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        ulong ne,
)"
R"(        ulong n4
)"
R"() {
)"
R"(    src0 = (global float*)((global char*)src0 + offset0);
)"
R"(    dst  = (global float*)((global char*)dst  + offsetd);
)"
R"(
)"
R"(    const ulong i = get_global_id(0);
)"
R"(
)"
R"(    if (i < n4) {
)"
R"(        vstore4(vload4(i, src0), i, dst);
)"
R"(    } else if (i == n4) {
)"
R"(        for (ulong t = n4 * 4; t < ne; ++t) {
)"
R"(            dst[t] = src0[t];
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_cpy_i32_f32(
)"
R"(        global int * src0,
)"
R"(        ulong offset0,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        int ne03,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int ne2,
)"
R"(        int ne3,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(    src0 = (global int *) ((global char *) src0 + offset0);
)"
R"(    dst  = (global float *) ((global char *) dst  + offsetd);
)"
R"(
)"
R"(    const ulong i01 = get_group_id(0);
)"
R"(    const ulong i02 = get_group_id(1);
)"
R"(    const ulong i03 = get_group_id(2);
)"
R"(
)"
R"(    uint4 di = cpy_dst_idx(((i03 * ne02 + i02) * ne01 + i01) * ne00 + get_local_id(0), ne0, ne1, ne2);
)"
R"(    for (ulong i00 = get_local_id(0); i00 < ne00; i00 += get_local_size(0)) {
)"
R"(        global const int * src = (global const int *) ((global char *) src0 + i00*nb00 + i01*nb01 + i02*nb02 + i03*nb03);
)"
R"(        global float * out = (global float *) ((global char *) dst + cpy_dst_off(di, nb0, nb1, nb2, nb3));
)"
R"(        out[0] = convert_float(src[0]);
)"
R"(        cpy_dst_next(&di, get_local_size(0), ne0, ne1, ne2);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(
)"
R"(kernel void kernel_cpy_f32_i32(
)"
R"(        global float * src0,
)"
R"(        ulong offset0,
)"
R"(        global int * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        int ne03,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int ne2,
)"
R"(        int ne3,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(    src0 = (global float *) ((global char *) src0 + offset0);
)"
R"(    dst  = (global int *) ((global char *) dst  + offsetd);
)"
R"(
)"
R"(    const ulong i01 = get_group_id(0);
)"
R"(    const ulong i02 = get_group_id(1);
)"
R"(    const ulong i03 = get_group_id(2);
)"
R"(
)"
R"(    uint4 di = cpy_dst_idx(((i03 * ne02 + i02) * ne01 + i01) * ne00 + get_local_id(0), ne0, ne1, ne2);
)"
R"(    for (ulong i00 = get_local_id(0); i00 < ne00; i00 += get_local_size(0)) {
)"
R"(        global const float * src = (global const float *) ((global char *) src0 + i00*nb00 + i01*nb01 + i02*nb02 + i03*nb03);
)"
R"(        global int * out = (global int *) ((global char *) dst + cpy_dst_off(di, nb0, nb1, nb2, nb3));
)"
R"(        out[0] = convert_int_rtz(src[0]);
)"
R"(        cpy_dst_next(&di, get_local_size(0), ne0, ne1, ne2);
)"
R"(    }
)"
R"(}
)"
