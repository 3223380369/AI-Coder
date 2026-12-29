R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(
)"
R"(#define LM_FIRST_256B   0
)"
R"(#define LM_SECOND_256B  64
)"
R"(#define LM_THIRD_256B   128
)"
R"(#define LM_FOURTH_256B  192
)"
R"(
)"
R"(
)"
R"(inline float16 mm_load_a(
)"
R"(    image1d_buffer_t matrix_A,
)"
R"(    uint subMatrixAStartInElements,
)"
R"(    int line_stride_matrix_A_in_bytes
)"
R"() {
)"
R"(    __private float8 regA;
)"
R"(    size_t sub_block_id_m = get_local_id(0);
)"
R"(
)"
R"(    uint a_texCoord = subMatrixAStartInElements/2 + (sub_block_id_m * line_stride_matrix_A_in_bytes/4);
)"
R"(
)"
R"(    regA.s0123  = read_imagef(matrix_A, a_texCoord/4);
)"
R"(    regA.s4567  = read_imagef(matrix_A, (a_texCoord+4)/4);
)"
R"(
)"
R"(    return convert_float16(as_half16(regA));
)"
R"(}
)"
R"(
)"
R"(inline float4 alu_32(
)"
R"(    float16 regA,
)"
R"(    __local float4 * matrix_B_vec
)"
R"() {
)"
R"(
)"
R"(    __private float4 rC = 0;
)"
R"(    int i = get_sub_group_id() * 64;
)"
R"(
)"
R"(    rC += regA.s0  * matrix_B_vec[i];
)"
R"(    rC += regA.s1  * matrix_B_vec[i + 16];
)"
R"(    rC += regA.s4  * matrix_B_vec[i + 1];
)"
R"(    rC += regA.s5  * matrix_B_vec[i + 17];
)"
R"(    rC += regA.s8  * matrix_B_vec[i + 2];
)"
R"(    rC += regA.s9  * matrix_B_vec[i + 18];
)"
R"(    rC += regA.sc  * matrix_B_vec[i + 3];
)"
R"(    rC += regA.sd  * matrix_B_vec[i + 19];
)"
R"(
)"
R"(    i += 32;
)"
R"(
)"
R"(    rC += regA.s2  * matrix_B_vec[i];
)"
R"(    rC += regA.s3  * matrix_B_vec[i + 16];
)"
R"(    rC += regA.s6  * matrix_B_vec[i + 1];
)"
R"(    rC += regA.s7  * matrix_B_vec[i + 17];
)"
R"(    rC += regA.sa  * matrix_B_vec[i + 2];
)"
R"(    rC += regA.sb  * matrix_B_vec[i + 18];
)"
R"(    rC += regA.se  * matrix_B_vec[i + 3];
)"
R"(    rC += regA.sf  * matrix_B_vec[i + 19];
)"
R"(
)"
R"(    return rC;
)"
R"(}
)"
R"(
)"
R"(inline float16 alu_16(
)"
R"(    float16 regA,
)"
R"(    __local float * matrix_B_local
)"
R"() {
)"
R"(    float16 out;
)"
R"(    __local float4 * matrix_B_vec = (__local float4*)matrix_B_local;
)"
R"(
)"
R"(    out.s0123 = alu_32(regA, matrix_B_vec);
)"
R"(    out.s4567 = alu_32(regA, matrix_B_vec + 4);
)"
R"(    out.s89ab = alu_32(regA, matrix_B_vec + 8);
)"
R"(    out.scdef = alu_32(regA, matrix_B_vec + 12);
)"
R"(
)"
R"(    return out;
)"
R"(}
)"
R"(
)"
R"(inline void mm_mad(
)"
R"(    __local float * matrix_B_local,
)"
R"(    float16 regA,
)"
R"(    float8 regB,
)"
R"(    uint b_localOffsetInWords,
)"
R"(    float16 * regC0_ptr,
)"
R"(    float16 * regC1_ptr
)"
R"() {
)"
R"(    int offset = b_localOffsetInWords + get_sub_group_id() * 256;
)"
R"(
)"
R"(    matrix_B_local[offset + LM_FIRST_256B] = regB.s0;
)"
R"(    matrix_B_local[offset + LM_SECOND_256B] = regB.s1;
)"
R"(    matrix_B_local[offset + LM_THIRD_256B] = regB.s2;
)"
R"(    matrix_B_local[offset + LM_FOURTH_256B] = regB.s3;
)"
R"(
)"
R"(    float16 add0 = alu_16(regA, matrix_B_local);
)"
R"(    *regC0_ptr += add0;
)"
R"(
)"
R"(    matrix_B_local[offset + LM_FIRST_256B] = regB.s4;
)"
R"(    matrix_B_local[offset + LM_SECOND_256B] = regB.s5;
)"
R"(    matrix_B_local[offset + LM_THIRD_256B] = regB.s6;
)"
R"(    matrix_B_local[offset + LM_FOURTH_256B] = regB.s7;
)"
R"(
)"
R"(    float16 add1 = alu_16(regA, matrix_B_local);
)"
R"(    *regC1_ptr += add1;
)"
R"(}
)"
R"(
)"
R"(#define TILESIZE_K 16
)"
R"(#define TILESIZE_M 64
)"
R"(#define TILESIZE_N 32
)"
R"(// Fuse KQ and block softmax into U8 P, block maxima and sums. No F32 score matrix is stored.
)"
R"(__kernel void mul_mm_f16_f32_kq_p8(
)"
R"(        __read_only  image1d_buffer_t matrix_A,
)"
R"(        __global float * matrix_B,
)"
R"(        __global uchar * qp,      // u8 P, [D_B][N][p_pitch]
)"
R"(        __global float * bmax,    // per 32-row block max,          [D_B][N][p_pitch/32]
)"
R"(        __global float * bsum,    // per block sum of exp(s - bmax), [D_B][N][p_pitch/32], negated for mixed blocks
)"
R"(        __global char * mask,    // f16 [>=M][N] view (chunk rows), row stride mask_nb1 bytes
)"
R"(        ulong offset_mask,
)"
R"(        ulong mask_nb1,
)"
R"(        float scale,
)"
R"(        float max_bias,
)"
R"(        float m0,
)"
R"(        float m1,
)"
R"(        int n_head_log2,
)"
R"(        int M,
)"
R"(        int K,
)"
R"(        int N,
)"
R"(        int D_A,
)"
R"(        int D_B,
)"
R"(        int p_pitch,             // bytes per P row, >= M, multiple of 32
)"
R"(        int gqa_fold
)"
R"() {
)"
R"(
)"
R"(    // Match the n-tile-first grid in ggml_cl_fa_kq_p8_dispatch.
)"
R"(    const uint m_blocks = (M+TILESIZE_M-1)/TILESIZE_M;
)"
R"(    uint block_id_n = get_global_id(1);
)"
R"(    uint block_id_m = get_global_id(2) % m_blocks;
)"
R"(    uint block_id_d = get_global_id(2) / m_blocks;
)"
R"(
)"
R"(    __private float16  regA;
)"
R"(    __private float8   regB;
)"
R"(    __private float16 regC0 = (float16)(0.0f);
)"
R"(    __private float16 regC1 = (float16)(0.0f);
)"
R"(
)"
R"(    const uint col   = block_id_m * TILESIZE_M;
)"
R"(    const uint row   = block_id_n * TILESIZE_N;
)"
R"(    const uint fold = (uint)gqa_fold;
)"
R"(    const uint depth_A = fold > 1 ? block_id_d : block_id_d / (D_B/D_A);
)"
R"(    const uint depth_B = block_id_d;
)"
R"(
)"
R"(    int line_stride_matrix_A_in_bytes = K * D_A * 2;
)"
R"(    int line_stride_matrix_B_in_bytes = K * D_B * 4;
)"
R"(
)"
R"(    const uint strideAinElements = line_stride_matrix_A_in_bytes / 2;
)"
R"(    const uint strideBinElements = line_stride_matrix_B_in_bytes / 4;
)"
R"(
)"
R"(    size_t sub_block_id_m = get_local_id(0);
)"
R"(
)"
R"(    uint b_localOffsetInWords = (sub_block_id_m/16)*16
)"
R"(                           + ((((sub_block_id_m)>>0)&1)<<2)
)"
R"(                           + ((((sub_block_id_m)>>1)&1)<<3)
)"
R"(                           + ((((sub_block_id_m)>>2)&1)<<0)
)"
R"(                           + ((((sub_block_id_m)>>3)&1)<<1);
)"
R"(
)"
R"(    uint2 b_globalOffsetInWords_xy = {((sub_block_id_m%4)*4), (sub_block_id_m>>2)};
)"
R"(    uint subMatrixAStartInElements = col * strideAinElements + depth_A * K;
)"
R"(    uint subMatrixBStartInElements = 0;
)"
R"(
)"
R"(    __local float matrix_B_local[1024];
)"
R"(
)"
R"(    // Folded columns enumerate (query, head within the KV group).
)"
R"(    const uint c0 = min(row + b_globalOffsetInWords_xy.y, (uint)N * fold - 1);
)"
R"(    const uint c1 = min(row + b_globalOffsetInWords_xy.y + 16, (uint)N * fold - 1);
)"
R"(    uint b_globalOffsetInWords00;
)"
R"(    uint b_globalOffsetInWords16;
)"
R"(    if (fold > 1) {
)"
R"(        b_globalOffsetInWords00 = (c0/fold)*strideBinElements + (depth_B*fold + c0%fold)*K + b_globalOffsetInWords_xy.x;
)"
R"(        b_globalOffsetInWords16 = (c1/fold)*strideBinElements + (depth_B*fold + c1%fold)*K + b_globalOffsetInWords_xy.x;
)"
R"(    } else {
)"
R"(        b_globalOffsetInWords00 = c0*strideBinElements + depth_B*K + b_globalOffsetInWords_xy.x;
)"
R"(        b_globalOffsetInWords16 = c1*strideBinElements + depth_B*K + b_globalOffsetInWords_xy.x;
)"
R"(    }
)"
R"(
)"
R"(    for (uint step=0; step < K; step+=TILESIZE_K) {
)"
R"(        regA = mm_load_a(matrix_A, subMatrixAStartInElements, line_stride_matrix_A_in_bytes);
)"
R"(
)"
R"(        uint b_coordInWords00 = subMatrixBStartInElements + b_globalOffsetInWords00;
)"
R"(        uint b_coordInWords16 = subMatrixBStartInElements + b_globalOffsetInWords16;
)"
R"(
)"
R"(        regB.s0123 = vload4(b_coordInWords00/4, matrix_B);
)"
R"(        regB.s4567 = vload4(b_coordInWords16/4, matrix_B);
)"
R"(
)"
R"(        mm_mad(matrix_B_local, regA, regB, b_localOffsetInWords, &regC0, &regC1);
)"
R"(
)"
R"(        subMatrixAStartInElements += TILESIZE_K;
)"
R"(        subMatrixBStartInElements += TILESIZE_K;
)"
R"(    }
)"
R"(
)"
R"(    // Transpose each score tile in local memory so one lane owns a 32-row softmax block.
)"
R"(    __local float p8_lds[2048];
)"
R"(    __local float * lds = p8_lds + get_sub_group_id() * 1024;
)"
R"(    const uint lane = get_local_id(0);
)"
R"(    __global const half * mrow = (__global const half *)(mask + offset_mask);
)"
R"(    const uint mstride = (uint)(mask_nb1 / 2);
)"
R"(    const int nblk = p_pitch / 32;
)"
R"(
)"
R"(    #pragma unroll
)"
R"(    for (int half_ = 0; half_ < 2; ++half_) {
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        const float16 cc = half_ == 0 ? regC0 : regC1;
)"
R"(        lds[ 0*64 + lane] = cc.s0; lds[ 1*64 + lane] = cc.s1; lds[ 2*64 + lane] = cc.s2; lds[ 3*64 + lane] = cc.s3;
)"
R"(        lds[ 4*64 + lane] = cc.s4; lds[ 5*64 + lane] = cc.s5; lds[ 6*64 + lane] = cc.s6; lds[ 7*64 + lane] = cc.s7;
)"
R"(        lds[ 8*64 + lane] = cc.s8; lds[ 9*64 + lane] = cc.s9; lds[10*64 + lane] = cc.sa; lds[11*64 + lane] = cc.sb;
)"
R"(        lds[12*64 + lane] = cc.sc; lds[13*64 + lane] = cc.sd; lds[14*64 + lane] = cc.se; lds[15*64 + lane] = cc.sf;
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        if (lane < 32) {
)"
R"(            const int  j = lane >> 1;
)"
R"(            const int  b = lane & 1;
)"
R"(            const uint c = row + half_*16 + j;
)"
R"(            const uint n = c / fold;
)"
R"(            const uint h = depth_B*fold + c % fold;
)"
R"(            if (c < (uint)N * fold) {
)"
R"(                float slope = 1.0f;
)"
R"(                if (max_bias > 0.0f) {
)"
R"(                    const float base = (int)h < n_head_log2 ? m0 : m1;
)"
R"(                    const int   ex   = (int)h < n_head_log2 ? (int)h + 1 : 2*((int)h - n_head_log2) + 1;
)"
R"(                    slope = pow(base, ex);
)"
R"(                }
)"
R"(                const uint kvb = col + b*32;               // first kv row of this block
)"
R"(                const __local float * src = lds + j*64 + b*32;
)"
R"(                float16 s0 = vload16(0, src);
)"
R"(                float16 s1 = vload16(1, src);
)"
R"(                const __global half * mp = mrow + (size_t)n*mstride + kvb;
)"
R"(                const half16  mh0 = vload16(0, mp);
)"
R"(                const half16  mh1 = vload16(1, mp);
)"
R"(                const float16 m0v = convert_float16(mh0);
)"
R"(                const float16 m1v = convert_float16(mh1);
)"
R"(                s0 = s0*scale + slope*m0v;
)"
R"(                s1 = s1*scale + slope*m1v;
)"
R"(                const float16 mx16 = fmax(s0, s1);
)"
R"(                const float8  mx8  = fmax(mx16.lo, mx16.hi);
)"
R"(                const float4  mx4  = fmax(mx8.lo, mx8.hi);
)"
R"(                const float2  mx2  = fmax(mx4.lo, mx4.hi);
)"
R"(                const float   amax = fmax(mx2.x, mx2.y);
)"
R"(                const uint prow = h*(uint)N + n;
)"
R"(                const uint blk  = kvb >> 5;
)"
R"(                float sum = 0.0f;
)"
R"(                uchar16 q0 = (uchar16)(0);
)"
R"(                uchar16 q1 = (uchar16)(0);
)"
R"(                // Use a finite sentinel: -cl-finite-math-only can remove infinity checks.
)"
R"(                if (amax > -1.0e30f) {
)"
R"(                    const float16 e0 = exp(s0 - amax);
)"
R"(                    const float16 e1 = exp(s1 - amax);
)"
R"(                    const float16 a16 = e0 + e1;
)"
R"(                    const float8  a8  = a16.lo + a16.hi;
)"
R"(                    const float4  a4  = a8.lo + a8.hi;
)"
R"(                    const float2  a2  = a4.lo + a4.hi;
)"
R"(                    sum = a2.x + a2.y;
)"
R"(                    // A negative sum marks a block with both visible and -INF masked entries.
)"
R"(                    if (any(as_ushort16(mh0) == (ushort)0xfc00) || any(as_ushort16(mh1) == (ushort)0xfc00)) {
)"
R"(                        sum = -sum;
)"
R"(                    }
)"
R"(                    q0 = convert_uchar16_sat_rte(e0*255.0f);
)"
R"(                    q1 = convert_uchar16_sat_rte(e1*255.0f);
)"
R"(                }
)"
R"(                __global uchar * qdst = qp + (size_t)prow*(size_t)p_pitch + (size_t)kvb;
)"
R"(                vstore16(q0, 0, qdst);
)"
R"(                vstore16(q1, 1, qdst);
)"
R"(                bmax[(size_t)prow*nblk + blk] = amax;
)"
R"(                bsum[(size_t)prow*nblk + blk] = sum;
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
