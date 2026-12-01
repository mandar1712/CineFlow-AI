// Small in-place radix-2 FFT (no dependencies). Used for spectral-flux onset detection.

/** Creates an FFT of power-of-two `size` with precomputed tables. */
export function createFFT(size) {
  if (size < 2 || (size & (size - 1)) !== 0) throw new RangeError('FFT size must be a power of two.')
  const levels = Math.log2(size)
  const reverse = new Uint32Array(size)
  for (let i = 0; i < size; i += 1) {
    let r = 0
    for (let b = 0; b < levels; b += 1) r = (r << 1) | ((i >>> b) & 1)
    reverse[i] = r
  }
  const cos = new Float64Array(size / 2)
  const sin = new Float64Array(size / 2)
  for (let i = 0; i < size / 2; i += 1) {
    cos[i] = Math.cos((2 * Math.PI * i) / size)
    sin[i] = Math.sin((2 * Math.PI * i) / size)
  }

  /** Transforms re/im (Float64Array, length `size`) in place. */
  function transform(re, im) {
    for (let i = 0; i < size; i += 1) {
      const j = reverse[i]
      if (j > i) {
        let t = re[i]
        re[i] = re[j]
        re[j] = t
        t = im[i]
        im[i] = im[j]
        im[j] = t
      }
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (half * 2)
      for (let start = 0; start < size; start += half * 2) {
        for (let k = 0; k < half; k += 1) {
          const wr = cos[k * step]
          const wi = -sin[k * step]
          const a = start + k
          const b = a + half
          const tr = re[b] * wr - im[b] * wi
          const ti = re[b] * wi + im[b] * wr
          re[b] = re[a] - tr
          im[b] = im[a] - ti
          re[a] += tr
          im[a] += ti
        }
      }
    }
  }

  return { size, transform }
}

/** Hann window of length n. */
export function hannWindow(n) {
  const w = new Float64Array(n)
  for (let i = 0; i < n; i += 1) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))
  return w
}
