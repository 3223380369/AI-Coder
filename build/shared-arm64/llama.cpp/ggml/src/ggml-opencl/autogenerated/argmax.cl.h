R"(#define ARGMAX_LANES_PER_ROW 32
)"
R"(#define ARGMAX_ROWS_PER_GROUP 2
)"
R"(#define ARGMAX_BLOCK_SIZE (ARGMAX_LANES_PER_ROW * ARGMAX_ROWS_PER_GROUP)
)"
R"(
)"
R"(kernel void kernel_argmax_f32_i32(
)"
R"(        global const char * src0,
)"
R"(        ulong               offset0,
)"
R"(        global char *       dst,
)"
R"(        ulong               offsetd,
)"
R"(        int                 ne00,
)"
R"(        int                 nrows) {
)"
R"(    const int local_id = get_local_id(0);
)"
R"(    const int col = local_id % ARGMAX_LANES_PER_ROW;
)"
R"(    const int row = get_group_id(1) * ARGMAX_ROWS_PER_GROUP + local_id / ARGMAX_LANES_PER_ROW;
)"
R"(
)"
R"(    float max_value = -INFINITY;
)"
R"(    int max_index = 0;
)"
R"(
)"
R"(    if (row < nrows) {
)"
R"(        global const float * src_row = (global const float *) (src0 + offset0) + row * ne00;
)"
R"(        for (int i = col; i < ne00; i += ARGMAX_LANES_PER_ROW) {
)"
R"(            const float value = src_row[i];
)"
R"(            if (value > max_value || (value == max_value && i > max_index)) {
)"
R"(                max_value = value;
)"
R"(                max_index = i;
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(
)"
R"(    local float max_values[ARGMAX_BLOCK_SIZE];
)"
R"(    local int max_indices[ARGMAX_BLOCK_SIZE];
)"
R"(
)"
R"(    max_values[local_id] = max_value;
)"
R"(    max_indices[local_id] = max_index;
)"
R"(
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    const int row_offset = local_id / ARGMAX_LANES_PER_ROW * ARGMAX_LANES_PER_ROW;
)"
R"(    for (int stride = ARGMAX_LANES_PER_ROW / 2; stride > 0; stride /= 2) {
)"
R"(        if (col < stride) {
)"
R"(            const float value = max_values[row_offset + col + stride];
)"
R"(            const int index = max_indices[row_offset + col + stride];
)"
R"(            if (value > max_values[row_offset + col] || (value == max_values[row_offset + col] && index > max_indices[row_offset + col])) {
)"
R"(                max_values[row_offset + col] = value;
)"
R"(                max_indices[row_offset + col] = index;
)"
R"(            }
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    }
)"
R"(
)"
R"(    if (col == 0 && row < nrows) {
)"
R"(        global int * dst_row = (global int *) (dst + offsetd) + row;
)"
R"(        dst_row[0] = max_indices[row_offset];
)"
R"(    }
)"
R"(}
)"
