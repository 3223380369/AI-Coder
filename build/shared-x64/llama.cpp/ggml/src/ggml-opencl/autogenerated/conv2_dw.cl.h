R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(kernel void kernel_conv2d_dw_f32_f32(
)"
R"(        global const float * weights,
)"
R"(        long                 weights_offset,
)"
R"(        global const float * input,
)"
R"(        long                 input_offset,
)"
R"(        global       float * output,
)"
R"(        long                 output_offset,
)"
R"(        long C,
)"
R"(        long N,
)"
R"(        long KW,
)"
R"(        long KH,
)"
R"(        long W,
)"
R"(        long H,
)"
R"(        long OW,
)"
R"(        long OH,
)"
R"(        int s0,
)"
R"(        int s1,
)"
R"(        int p0,
)"
R"(        int p1,
)"
R"(        int d0,
)"
R"(        int d1,
)"
R"(        long nb01,
)"
R"(        long nb03,
)"
R"(        long nb11,
)"
R"(        long nb12,
)"
R"(        long nb13,
)"
R"(        long nb1,
)"
R"(        long nb2,
)"
R"(        long nb3
)"
R"() {
)"
R"(    weights = (global const float *) ((global const char *) weights + weights_offset);
)"
R"(    input = (global const float *) ((global const char *) input + input_offset);
)"
R"(    output = (global float *) ((global char *) output + output_offset);
)"
R"(
)"
R"(    const long gid = get_global_id(0);
)"
R"(    const long OHW = OH * OW;
)"
R"(    const long COHW = C * OHW;
)"
R"(    const long total = N * COHW;
)"
R"(    if (gid >= total) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const long n = gid / COHW;
)"
R"(    const long c_rem = gid - n * COHW;
)"
R"(    const long c = c_rem / OHW;
)"
R"(    const long oh = (c_rem - c * OHW) / OW;
)"
R"(    const long ow = c_rem - c * OHW - oh * OW;
)"
R"(
)"
R"(    float sum = 0.0f;
)"
R"(    for (long kh = 0; kh < KH; ++kh) {
)"
R"(        const long ih = oh * s1 + kh * d1 - p1;
)"
R"(        if (ih < 0 || ih >= H) {
)"
R"(            continue;
)"
R"(        }
)"
R"(        for (long kw = 0; kw < KW; ++kw) {
)"
R"(            const long iw = ow * s0 + kw * d0 - p0;
)"
R"(            if (iw < 0 || iw >= W) {
)"
R"(                continue;
)"
R"(            }
)"
R"(            const long weight_idx = kw + kh * nb01 + c * nb03;
)"
R"(            const long input_idx = iw + ih * nb11 + c * nb12 + n * nb13;
)"
R"(            sum += weights[weight_idx] * input[input_idx];
)"
R"(        }
)"
R"(    }
)"
R"(
)"
R"(    const long output_idx = ow + oh * nb1 + c * nb2 + n * nb3;
)"
R"(    output[output_idx] = sum;
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_conv2d_dwf16_f32(
)"
R"(        global const half * weights,
)"
R"(        long                weights_offset,
)"
R"(        global const float * input,
)"
R"(        long                 input_offset,
)"
R"(        global       float * output,
)"
R"(        long                 output_offset,
)"
R"(        long C,
)"
R"(        long N,
)"
R"(        long KW,
)"
R"(        long KH,
)"
R"(        long W,
)"
R"(        long H,
)"
R"(        long OW,
)"
R"(        long OH,
)"
R"(        int s0,
)"
R"(        int s1,
)"
R"(        int p0,
)"
R"(        int p1,
)"
R"(        int d0,
)"
R"(        int d1,
)"
R"(        long nb01,
)"
R"(        long nb03,
)"
R"(        long nb11,
)"
R"(        long nb12,
)"
R"(        long nb13,
)"
R"(        long nb1,
)"
R"(        long nb2,
)"
R"(        long nb3
)"
R"() {
)"
R"(    weights = (global const half *) ((global const char *) weights + weights_offset);
)"
R"(    input = (global const float *) ((global const char *) input + input_offset);
)"
R"(    output = (global float *) ((global char *) output + output_offset);
)"
R"(
)"
R"(    const long gid = get_global_id(0);
)"
R"(    const long OHW = OH * OW;
)"
R"(    const long COHW = C * OHW;
)"
R"(    const long total = N * COHW;
)"
R"(    if (gid >= total) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const long n = gid / COHW;
)"
R"(    const long c_rem = gid - n * COHW;
)"
R"(    const long c = c_rem / OHW;
)"
R"(    const long oh = (c_rem - c * OHW) / OW;
)"
R"(    const long ow = c_rem - c * OHW - oh * OW;
)"
R"(
)"
R"(    float sum = 0.0f;
)"
R"(    for (long kh = 0; kh < KH; ++kh) {
)"
R"(        const long ih = oh * s1 + kh * d1 - p1;
)"
R"(        if (ih < 0 || ih >= H) {
)"
R"(            continue;
)"
R"(        }
)"
R"(        for (long kw = 0; kw < KW; ++kw) {
)"
R"(            const long iw = ow * s0 + kw * d0 - p0;
)"
R"(            if (iw < 0 || iw >= W) {
)"
R"(                continue;
)"
R"(            }
)"
R"(            const long weight_idx = kw + kh * nb01 + c * nb03;
)"
R"(            const long input_idx = iw + ih * nb11 + c * nb12 + n * nb13;
)"
R"(            sum += (float) weights[weight_idx] * input[input_idx];
)"
R"(        }
)"
R"(    }
)"
R"(
)"
R"(    const long output_idx = ow + oh * nb1 + c * nb2 + n * nb3;
)"
R"(    output[output_idx] = sum;
)"
R"(}
)"
