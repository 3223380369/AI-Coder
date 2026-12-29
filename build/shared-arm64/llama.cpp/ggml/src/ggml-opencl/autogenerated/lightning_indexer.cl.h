R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#ifdef cl_khr_subgroup_shuffle
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroup_shuffle : enable
)"
R"(#endif
)"
R"(
)"
R"(kernel void kernel_lightning_indexer(
)"
R"(        global const char * q,
)"
R"(        ulong offset_q,
)"
R"(        global const char * k,
)"
R"(        ulong offset_k,
)"
R"(        global const char * w,
)"
R"(        ulong offset_w,
)"
R"(        global const char * mask,
)"
R"(        ulong offset_m,
)"
R"(        global float * dst,
)"
R"(        ulong offset_d,
)"
R"(        int head_size,
)"
R"(        int n_heads,
)"
R"(        int n_tokens,
)"
R"(        int n_keys,
)"
R"(        int n_masks,
)"
R"(        int type_k,
)"
R"(        ulong nbq1,
)"
R"(        ulong nbq2,
)"
R"(        ulong nbq3,
)"
R"(        ulong nbk2,
)"
R"(        ulong nbk3,
)"
R"(        ulong nbw1,
)"
R"(        ulong nbw3,
)"
R"(        ulong nbm1,
)"
R"(        ulong nbm3,
)"
R"(        int use_shuffle
)"
R"() {
)"
R"(    const int tid = get_local_id(0);
)"
R"(    const int lane = tid & (use_shuffle ? 3 : 15);
)"
R"(    const int key = use_shuffle ? get_group_id(0)*16 + tid/4 : get_group_id(0)*4 + tid/16;
)"
R"(    const int token = get_group_id(1);
)"
R"(    const int stream = get_group_id(2);
)"
R"(
)"
R"(    q += offset_q + token*nbq2 + stream*nbq3;
)"
R"(    k += offset_k + (ulong) key*nbk2 + stream*nbk3;
)"
R"(    w += offset_w + token*nbw1 + stream*nbw3;
)"
R"(    mask += offset_m + token*nbm1 + (stream % n_masks)*nbm3;
)"
R"(    dst = (global float *) ((global char *) dst + offset_d);
)"
R"(
)"
R"(#ifdef cl_khr_subgroup_shuffle
)"
R"(    if (use_shuffle) {
)"
R"(        // Each group of four lanes keeps one key for all query heads.
)"
R"(        float4 cached[8];
)"
R"(        #pragma unroll
)"
R"(        for (int j = 0; j < 8; ++j) {
)"
R"(            const int i = 4*(lane + j*4);
)"
R"(            cached[j] = key < n_keys ? (type_k == 0 ? vload4(0, (global const float *) k + i) : convert_float4(vload4(0, (global const half *) k + i))) : (float4) (0.0f);
)"
R"(        }
)"
R"(
)"
R"(        float score = 0.0f;
)"
R"(        for (int h = 0; h < n_heads; ++h) {
)"
R"(            global const float * q_head = (global const float *) (q + h*nbq1);
)"
R"(            float4 sum = (float4) (0.0f);
)"
R"(            #pragma unroll
)"
R"(            for (int j = 0; j < 8; ++j) {
)"
R"(                sum = mad(vload4(0, q_head + 4*(lane + j*4)), cached[j], sum);
)"
R"(            }
)"
R"(            float value = sum.s0 + sum.s1 + sum.s2 + sum.s3;
)"
R"(            value += sub_group_shuffle_xor(value, 2);
)"
R"(            value += sub_group_shuffle_xor(value, 1);
)"
R"(            if (lane == 0) {
)"
R"(                score = mad(fmax(value, 0.0f), ((global const float *) w)[h], score);
)"
R"(            }
)"
R"(        }
)"
R"(        if (lane == 0 && key < n_keys) {
)"
R"(            dst[((ulong) stream*n_tokens + token)*n_keys + key] = score + (float) ((global const half *) mask)[key];
)"
R"(        }
)"
R"(        return;
)"
R"(    }
)"
R"(#endif
)"
R"(
)"
R"(    local float sums[64];
)"
R"(    float score = 0.0f;
)"
R"(    for (int h = 0; h < n_heads; ++h) {
)"
R"(        global const float * q_head = (global const float *) (q + h*nbq1);
)"
R"(        float sum = 0.0f;
)"
R"(        if (key < n_keys) {
)"
R"(            for (int i = lane; i < head_size; i += 16) {
)"
R"(                float kv;
)"
R"(                if (type_k == 0) {
)"
R"(                    kv = ((global const float *) k)[i];
)"
R"(                } else {
)"
R"(                    kv = (float) ((global const half *) k)[i];
)"
R"(                }
)"
R"(                sum = mad(q_head[i], kv, sum);
)"
R"(            }
)"
R"(        }
)"
R"(        sums[tid] = sum;
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        for (int stride = 8; stride > 0; stride /= 2) {
)"
R"(            if (lane < stride) {
)"
R"(                sums[tid] += sums[tid + stride];
)"
R"(            }
)"
R"(            barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        }
)"
R"(        if (lane == 0) {
)"
R"(            score = mad(fmax(sums[tid], 0.0f), ((global const float *) w)[h], score);
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    }
)"
R"(
)"
R"(    if (lane == 0 && key < n_keys) {
)"
R"(        dst[((ulong) stream*n_tokens + token)*n_keys + key] = score + (float) ((global const half *) mask)[key];
)"
R"(    }
)"
R"(}
)"
