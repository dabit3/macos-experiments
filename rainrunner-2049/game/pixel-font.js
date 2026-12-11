(() => {
  const glyphs = {
    A: "0E11111F111111", B: "1E11111E11111E", C: "0E11101010110E", D: "1E11111111111E",
    E: "1F10101E10101F", F: "1F10101E101010", G: "0E11101711110F", H: "1111111F111111",
    I: "0E04040404040E", J: "0702020212120C", K: "11121418141211", L: "1010101010101F",
    M: "111B1515111111", N: "11191915131311", O: "0E11111111110E", P: "1E11111E101010",
    Q: "0E11111115120D", R: "1E11111E141211", S: "0F10100E01011E", T: "1F040404040404",
    U: "1111111111110E", V: "11111111110A04", W: "11111115151B11", X: "11110A040A1111",
    Y: "11110A04040404", Z: "1F01020408101F",
    0: "0E11131519110E", 1: "040C040404040E", 2: "0E11010204081F", 3: "1E01010601111E",
    4: "02060A121F0202", 5: "1F101E0101110E", 6: "0608101E11110E", 7: "1F010204080808",
    8: "0E11110E11110E", 9: "0E11110F01020C",
    "/": "01010204081010", ".": "00000000000C0C", ":": "000C0C000C0C00", "-": "0000001F000000",
    ">": "10080402040810", "<": "01020408040201", "!": "04040404040004", "?": "0E110204040004",
    "'": "04040800000000", "+": "0004041F040400", ",": "00000000000408"
  };
  const rows = Object.fromEntries(Object.entries(glyphs).map(([id, value]) =>
    [id, value.match(/../g).map(n => parseInt(n, 16))]));
  window.RainPixel = {
    width(text, scale) { return Math.max(0, text.length * 6 - 1) * scale; },
    draw(ctx, text, x, y, scale, color) {
      ctx.fillStyle = color;
      x = Math.round(x);
      y = Math.round(y);
      for (const ch of text.toUpperCase().replace(/[’‘]/g, "'")) {
        const glyph = rows[ch] || [];
        glyph.forEach((row, j) => {
          for (let i = 0; i < 5; i++) {
            if (row & 16 >> i) ctx.fillRect(x + i * scale, y + j * scale, scale, scale);
          }
        });
        x += scale * 6;
      }
    }
  };
})();
