R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(kernel void kernel_im2col_3d_f16(
)"
R"(        global float * src1,
)"
R"(        ulong offset1,
)"
R"(        global half * dst,
)"
R"(        ulong offsetd,
)"
R"(        long IC,
)"
R"(        long ID,
)"
R"(        long IH,
)"
R"(        long IW,
)"
R"(        long KD,
)"
R"(        long KH,
)"
R"(        long KW,
)"
R"(        long OD,
)"
R"(        long OH,
)"
R"(        long OW,
)"
R"(        long N,
)"
R"(        long stride_x,
)"
R"(        long stride_y,
)"
R"(        long stride_z,
)"
R"(        long stride_q,
)"
R"(        int s0,
)"
R"(        int s1,
)"
R"(        int s2,
)"
R"(        int p0,
)"
R"(        int p1,
)"
R"(        int p2,
)"
R"(        int d0,
)"
R"(        int d1,
)"
R"(        int d2
)"
R"() {
)"
R"(    const int ic = (int)IC;
)"
R"(    const int kd = (int)KD;
)"
R"(    const int kh = (int)KH;
)"
R"(    const int kw = (int)KW;
)"
R"(    const int od = (int)OD;
)"
R"(    const int oh = (int)OH;
)"
R"(    const int ow = (int)OW;
)"
R"(    const int n  = (int)N;
)"
R"(
)"
R"(    const int KD_KH_KW    = kd * kh * kw;
)"
R"(    const int KH_KW       = kh * kw;
)"
R"(    const int IC_KD_KH_KW = ic * KD_KH_KW;
)"
R"(
)"
R"(    const int i = (int)get_global_id(0);
)"
R"(    if (i >= IC_KD_KH_KW) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const int iow = (int)get_global_id(1);
)"
R"(    if (iow >= ow) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const int OD_OH = od * oh;
)"
R"(    const int iz = (int)get_global_id(2);
)"
R"(    if (iz >= n * OD_OH) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    src1 = (global float*)((global char*)src1 + offset1);
)"
R"(    dst  = (global half*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    const int iic = i / KD_KH_KW;
)"
R"(    const int ikd = (i - iic * KD_KH_KW) / KH_KW;
)"
R"(    const int ikh = (i - iic * KD_KH_KW - ikd * KH_KW) / kw;
)"
R"(    const int ikw = i % kw;
)"
R"(
)"
R"(    const int in  = iz / OD_OH;
)"
R"(    const int iod = (iz - in * OD_OH) / oh;
)"
R"(    const int ioh = iz % oh;
)"
R"(
)"
R"(    const int iiw = iow * s0 + ikw * d0 - p0;
)"
R"(    const int iih = ioh * s1 + ikh * d1 - p1;
)"
R"(    const int iid = iod * s2 + ikd * d2 - p2;
)"
R"(
)"
R"(    const long offset_dst =
)"
R"(        (long)(iz * ow + iow) * (long)IC_KD_KH_KW +
)"
R"(        (long)(iic * KD_KH_KW + ikd * KH_KW + ikh * kw + ikw);
)"
R"(
)"
R"(    if (iih < 0 || iih >= IH || iiw < 0 || iiw >= IW || iid < 0 || iid >= ID) {
)"
R"(        dst[offset_dst] = 0.0f;
)"
R"(    } else {
)"
R"(        const long offset_src =
)"
R"(            (long)(in * ic + iic) * stride_q + (long)iid * stride_z +
)"
R"(            (long)iih * stride_y + (long)iiw * stride_x;
)"
R"(        dst[offset_dst] = convert_half_rte(src1[offset_src]);
)"
R"(    }
)"
R"(}
)"
