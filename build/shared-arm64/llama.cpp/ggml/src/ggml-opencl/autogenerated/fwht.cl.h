R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(kernel void kernel_fwht(
)"
R"(        global const char * src,
)"
R"(        ulong offset_src,
)"
R"(        global char * dst,
)"
R"(        ulong offset_dst,
)"
R"(        int n,
)"
R"(        ulong ne1,
)"
R"(        ulong ne2,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3,
)"
R"(        float scale,
)"
R"(        local float * work) {
)"
R"(    const ulong row = get_group_id(1);
)"
R"(    const ulong i1 = row % ne1;
)"
R"(    const ulong i2 = row / ne1 % ne2;
)"
R"(    const ulong i3 = row / ne1 / ne2;
)"
R"(    global const SRC_TYPE * x = (global const SRC_TYPE *)(src + offset_src + i1*nb1 + i2*nb2 + i3*nb3);
)"
R"(    global float * y = (global float *)(dst + offset_dst) + row*n;
)"
R"(    const int tid = get_local_id(0);
)"
R"(    const int nth = get_local_size(0);
)"
R"(
)"
R"(    for (int i = tid; i < n; i += nth) {
)"
R"(        work[i] = (float)x[i] * scale;
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    for (int h = 1; h < n; h *= 2) {
)"
R"(        for (int i = tid; i < n/2; i += nth) {
)"
R"(            const int j = 2*i - (i & (h - 1));
)"
R"(            const float a = work[j];
)"
R"(            const float b = work[j + h];
)"
R"(            work[j] = a + b;
)"
R"(            work[j + h] = a - b;
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    }
)"
R"(
)"
R"(    for (int i = tid; i < n; i += nth) {
)"
R"(        y[i] = work[i];
)"
R"(    }
)"
R"(}
)"
