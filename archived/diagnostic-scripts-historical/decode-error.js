// Decode the error buffer from the API response
const errorData = [10, 124, 10, 3, 232, 3, 2, 18, 35, 84, 104, 101, 32, 114, 101, 113, 117, 105, 114, 101, 100, 32, 102, 105, 101, 108, 100, 32, 119, 97, 115, 32, 110, 111, 116, 32, 112, 114, 101, 115, 101, 110, 116, 46, 26, 2, 42, 0, 34, 76, 18, 26, 10, 22, 99, 111, 110, 118, 101, 114, 115, 105, 111, 110, 95, 97, 100, 106, 117, 115, 116, 109, 101, 110, 116, 115];

const buffer = Buffer.from(errorData);
const text = buffer.toString('utf8');

console.log('Decoded error message:');
console.log(text);

// Parse for human-readable parts
const humanReadable = text.match(/[A-Za-z0-9 _.,!?'-]+/g);
console.log('\nReadable parts:');
humanReadable.forEach(part => {
  if (part.length > 3) {
    console.log(`  - ${part}`);
  }
});
