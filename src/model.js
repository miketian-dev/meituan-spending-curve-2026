'use strict';

// Percentages are expressed as 0..100 in both directions.
function createModel({scale, shape, shift, lo, hi}) {
  function spending(p) {
    if (!Number.isFinite(p) || p < 0 || p >= 100) throw RangeError('Invalid percentile');
    return shift + scale * Math.pow(-Math.log1p(-p / 100), 1 / shape);
  }

  function percentile(x) {
    if (!Number.isFinite(x) || x < shift) throw RangeError('Invalid amount');
    return -100 * Math.expm1(-Math.pow((x - shift) / scale, shape));
  }

  // Spread the top ranks by plotting the log of the complementary share.
  function axis(mode) {
    const min = mode === 'top' ? 99 : lo;
    const max = mode === 'fit' ? hi : 99.99;
    const log = mode === 'spread';
    const forward = p => log ? -Math.log(100 - p) : p;
    const inverse = u => log ? 100 - Math.exp(-u) : u;
    const left = forward(min), span = forward(max) - left;
    return {
      min, max,
      offset: p => (forward(p) - left) / span,
      rank: t => t <= 0 ? min : t >= 1 ? max : inverse(left + t * span)
    };
  }

  return {lo, hi, spending, percentile, axis, median: spending(50)};
}

if (typeof module !== 'undefined') module.exports = createModel;
