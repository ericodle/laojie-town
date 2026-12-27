/** The computer shop's cheat sheet: enough JavaScript for the exercises, without solving any of them. A test runs every line that says what it gives. */
export const CHEATS: readonly { name: string; code: string }[] = [
  { name: 'Remember a value', code: `let count = 5;
count = count + 1;
count += 10;
count              // 16` },
  { name: 'Arrays', code: `const jars = [8, 3, 6];
jars[0]            // 8
jars.length        // 3
jars[jars.length - 1]  // 6
jars.push(9);      // add to the end
jars               // [8, 3, 6, 9]` },
  { name: 'Repeat for each position', code: `const jars = [8, 3, 6];
for (let i = 0; i < jars.length; i++) {
    console.log(i, jars[i]);
}` },
  { name: 'Repeat for each value', code: `const jars = [8, 3, 6];
for (const jar of jars) {
    console.log(jar);
}` },
  { name: 'Decide', code: `const age = 70;
if (age >= 65) {
    console.log("half price");
} else {
    console.log("full price");
}` },
  { name: 'Compare', code: `3 === 3            // true
3 !== 3            // false
3 < 5              // true
3 >= 5             // false
3 < 5 && 5 < 4     // false
3 < 5 || 5 < 4     // true` },
  { name: 'Functions', code: `function double(n) {
    return n * 2;  // stops here
}
double(4)          // 8` },
  { name: 'Easy to mix up', code: `let n = 1;         // = stores
n === 1            // true
[8, 3][2]          // undefined` },
];
