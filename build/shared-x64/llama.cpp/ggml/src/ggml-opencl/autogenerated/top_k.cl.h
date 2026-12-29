R"(#ifdef cl_khr_subgroups
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(#endif
)"
R"(
)"
R"(uint top_k_key(float value) {
)"
R"(    uint bits = as_uint(value);
)"
R"(    if ((bits & 0x7fffffffu) == 0) {
)"
R"(        bits = 0;
)"
R"(    }
)"
R"(    return bits & 0x80000000u ? ~bits : bits ^ 0x80000000u;
)"
R"(}
)"
R"(
)"
R"(uint4 top_k_keys(global const char * src, int i, int n, ulong nb0) {
)"
R"(    if (nb0 == sizeof(float) && i + 3 < n) {
)"
R"(        const float4 v = vload4(0, (global const float *) src + i);
)"
R"(        return (uint4) (top_k_key(v.s0), top_k_key(v.s1), top_k_key(v.s2), top_k_key(v.s3));
)"
R"(    }
)"
R"(    return (uint4) (
)"
R"(        i     < n ? top_k_key(*(global const float *) (src + (ulong)  i     *nb0)) : 0,
)"
R"(        i + 1 < n ? top_k_key(*(global const float *) (src + (ulong) (i + 1)*nb0)) : 0,
)"
R"(        i + 2 < n ? top_k_key(*(global const float *) (src + (ulong) (i + 2)*nb0)) : 0,
)"
R"(        i + 3 < n ? top_k_key(*(global const float *) (src + (ulong) (i + 3)*nb0)) : 0);
)"
R"(}
)"
R"(
)"
R"(void top_k_store(global int * dst, global uint2 * candidates, global const char * src,
)"
R"(        ulong nb0, int indexed, int base, int i, uint pos) {
)"
R"(    const int index = indexed ? *(global const int *) (src + (ulong) i*nb0 + sizeof(float)) : base + i;
)"
R"(    if (candidates) {
)"
R"(        candidates[pos] = (uint2) (as_uint(*(global const float *) (src + (ulong) i*nb0)), index);
)"
R"(    } else {
)"
R"(        dst[pos] = index;
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(void top_k_select(
)"
R"(        global const char * src,
)"
R"(        global int * dst,
)"
R"(        global uint2 * candidates,
)"
R"(        ulong nb00,
)"
R"(        int ne00,
)"
R"(        int k,
)"
R"(        int base,
)"
R"(        int indexed,
)"
R"(        local uint * hist
)"
R"() {
)"
R"(    const int tid = get_local_id(0);
)"
R"(    const int nth = get_local_size(0);
)"
R"(    if (k == ne00) {
)"
R"(        for (int i = tid; i < ne00; i += nth) {
)"
R"(            top_k_store(dst, candidates, src, nb00, indexed, base, i, i);
)"
R"(        }
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    uint prefix = 0;
)"
R"(    uint mask = 0;
)"
R"(    uint rank = k;
)"
R"(    for (int shift = 24; shift >= 0; shift -= 8) {
)"
R"(        for (int i = tid; i < 256; i += nth) {
)"
R"(            hist[i] = 0;
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        for (int i = 4*tid; i < ne00; i += 4*nth) {
)"
R"(            const uint4 v = top_k_keys(src, i, ne00, nb00);
)"
R"(            const uint keys[4] = {v.s0, v.s1, v.s2, v.s3};
)"
R"(            #pragma unroll
)"
R"(            for (int j = 0; j < 4; ++j) {
)"
R"(                const uint key = keys[j];
)"
R"(                if (i + j < ne00 && (key & mask) == prefix) {
)"
R"(                    atomic_inc(hist + ((key >> shift) & 255));
)"
R"(                }
)"
R"(            }
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        if (tid == 0) {
)"
R"(            uint above = 0;
)"
R"(            for (int b = 255; b >= 0; --b) {
)"
R"(                uint count = hist[b];
)"
R"(                if (above + count >= rank) {
)"
R"(                    hist[256] = b;
)"
R"(                    hist[257] = rank - above;
)"
R"(                    hist[258] = count;
)"
R"(                    break;
)"
R"(                }
)"
R"(                above += count;
)"
R"(            }
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        prefix |= hist[256] << shift;
)"
R"(        rank = hist[257];
)"
R"(        const bool done = hist[258] == rank;
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        if (done) {
)"
R"(            // The whole bucket is selected, so its low bits do not matter.
)"
R"(            break;
)"
R"(        }
)"
R"(        mask |= 255u << shift;
)"
R"(    }
)"
R"(
)"
R"(    uint greater = 0;
)"
R"(    uint equal = 0;
)"
R"(    for (int i = 4*tid; i < ne00; i += 4*nth) {
)"
R"(        const uint4 v = top_k_keys(src, i, ne00, nb00);
)"
R"(        const uint keys[4] = {v.s0, v.s1, v.s2, v.s3};
)"
R"(        #pragma unroll
)"
R"(        for (int j = 0; j < 4; ++j) {
)"
R"(            greater += i + j < ne00 && keys[j] > prefix;
)"
R"(            equal += i + j < ne00 && keys[j] == prefix;
)"
R"(        }
)"
R"(    }
)"
R"(    uint pos_greater;
)"
R"(    uint pos_equal;
)"
R"(#ifdef cl_khr_subgroups
)"
R"(    const uint sg = get_sub_group_id();
)"
R"(    const uint nsg = get_num_sub_groups();
)"
R"(    const uint total_greater = sub_group_reduce_add(greater);
)"
R"(    const uint total_equal = sub_group_reduce_add(equal);
)"
R"(    pos_greater = sub_group_scan_exclusive_add(greater);
)"
R"(    pos_equal = sub_group_scan_exclusive_add(equal);
)"
R"(    if (get_sub_group_local_id() == 0) {
)"
R"(        hist[sg] = total_greater;
)"
R"(        hist[nsg + sg] = total_equal;
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    for (uint i = 0; i < nsg; ++i) {
)"
R"(        pos_equal += hist[i];
)"
R"(        if (i < sg) {
)"
R"(            pos_greater += hist[i];
)"
R"(            pos_equal += hist[nsg + i];
)"
R"(        }
)"
R"(    }
)"
R"(#else
)"
R"(    hist[tid] = greater;
)"
R"(    hist[nth + tid] = equal;
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    pos_greater = 0;
)"
R"(    pos_equal = 0;
)"
R"(    for (int i = 0; i < nth; ++i) {
)"
R"(        pos_equal += hist[i];
)"
R"(        if (i < tid) {
)"
R"(            pos_greater += hist[i];
)"
R"(            pos_equal += hist[nth + i];
)"
R"(        }
)"
R"(    }
)"
R"(#endif
)"
R"(    for (int i = 4*tid; i < ne00; i += 4*nth) {
)"
R"(        const uint4 v = top_k_keys(src, i, ne00, nb00);
)"
R"(        const uint keys[4] = {v.s0, v.s1, v.s2, v.s3};
)"
R"(        #pragma unroll
)"
R"(        for (int j = 0; j < 4; ++j) {
)"
R"(            if (i + j < ne00) {
)"
R"(                if (keys[j] > prefix) {
)"
R"(                    top_k_store(dst, candidates, src, nb00, indexed, base, i + j, pos_greater++);
)"
R"(                } else if (keys[j] == prefix && pos_equal < k) {
)"
R"(                    top_k_store(dst, candidates, src, nb00, indexed, base, i + j, pos_equal++);
)"
R"(                }
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_top_k_f32(
)"
R"(        global const char * src,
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
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int k_max,
)"
R"(        local uint * hist,
)"
R"(        global uint2 * candidates,
)"
R"(        int tile_width
)"
R"() {
)"
R"(    const ulong row = get_group_id(1);
)"
R"(    const int part = get_group_id(0);
)"
R"(    const int parts = get_num_groups(0);
)"
R"(    const int base = part*tile_width;
)"
R"(    const int n = min(ne00 - base, tile_width);
)"
R"(    const int k = min(k_max, n);
)"
R"(    const int out_width = (parts - 1)*k_max + min(k_max, ne00 - (parts - 1)*tile_width);
)"
R"(    src += offset0 + (row % ne01)*nb01 + (row / ne01 % ne02)*nb02 + (row / ne01 / ne02)*nb03 + (ulong) base*nb00;
)"
R"(    if (candidates) {
)"
R"(        candidates += row*out_width + part*k_max;
)"
R"(    } else {
)"
R"(        dst = (global int *) ((global char *) dst + offsetd) + row*out_width + part*k_max;
)"
R"(    }
)"
R"(    top_k_select(src, dst, candidates, nb00, n, k, base, 0, hist);
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_top_k_merge_f32(
)"
R"(        global const uint2 * candidates,
)"
R"(        global int * dst,
)"
R"(        ulong offsetd,
)"
R"(        int n_candidates,
)"
R"(        int k,
)"
R"(        local uint * hist
)"
R"() {
)"
R"(    const ulong row = get_group_id(1);
)"
R"(    candidates += row*n_candidates;
)"
R"(    dst = (global int *) ((global char *) dst + offsetd) + row*k;
)"
R"(    top_k_select((global const char *) candidates, dst, 0, sizeof(uint2), n_candidates, k, 0, 1, hist);
)"
R"(}
)"
