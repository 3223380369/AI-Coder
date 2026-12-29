function add(a, b) {
  return a + b;
}
function bad(x) {
  if (x = 1) return true;
  return false;
}
module.exports = { add, bad };