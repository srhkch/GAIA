/* Sun at (0, 0, 0). One unit is a parsec.
   x toward ra 0°, dec 0°. y toward ra 90°. z toward the north celestial pole.
   parallax is milliarcseconds. pmra already includes cos(dec).
   rv is km/s or null. year is years after 2017.5.
*/
function position(star, year) {
  const ra = (star.ra * Math.PI) / 180;
  const dec = (star.dec * Math.PI) / 180;
  const cosDec = Math.cos(dec);
  const sinDec = Math.sin(dec);
  const cosRa = Math.cos(ra);
  const sinRa = Math.sin(ra);
  const dist = 1000 / star.parallax;

  let x = dist * cosDec * cosRa;
  let y = dist * cosDec * sinRa;
  let z = dist * sinDec;
  if (!year) return { x, y, z };

  const step = year / (star.parallax * 206264.806);
  const east = (star.pmra || 0) * step;
  const north = (star.pmdec || 0) * step;
  x += -sinRa * east - sinDec * cosRa * north;
  y += cosRa * east - sinDec * sinRa * north;
  z += cosDec * north;

  if (star.rv != null) {
    const radial = star.rv * 1.0227e-6 * year;
    x += radial * cosDec * cosRa;
    y += radial * cosDec * sinRa;
    z += radial * sinDec;
  }
  return { x, y, z };
}
