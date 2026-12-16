/** One colour per function on a graph. Dark values sit on the chalkboard, light values on paper. */
export const FN_COLORS_DARK = ['#f2dc8a', '#8fd3b0', '#f4907c', '#8ec5f0', '#c9aaf2', '#f0b27a']
export const FN_COLORS_LIGHT = ['#2a7a58', '#c2410c', '#1d6fb8', '#8e44ad', '#b7791f', '#c0392b']

export const fnColor = (index: number, dark: boolean): string => {
  const list = dark ? FN_COLORS_DARK : FN_COLORS_LIGHT
  return list[index % list.length]
}
