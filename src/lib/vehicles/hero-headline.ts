/** "JEEP" -> "Jeep"; short names such as BMW and GMC stay as typed. */
function displayMake(make: string): string {
  const m = make.trim();
  return m.length > 3 && m === m.toUpperCase() ? m[0] + m.slice(1).toLowerCase() : m;
}

/** Home page headline built from the listed cars, so it never names a make we no longer rent. */
export function heroHeadline(makes: string[]): string {
  const names = [...new Set(makes.map(displayMake).filter(Boolean))].slice(0, 3);
  if (names.length === 0) return "Rent a car in Jersey City.";
  const article = /^[aeiou]/i.test(names[0]) ? "an" : "a";
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
  return `Rent ${article} ${list} in Jersey City.`;
}
