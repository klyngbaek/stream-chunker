'use strict';

// Collect every chunk a stream emits, one array entry per 'data' event.
//
// Don't use async iteration or Array.fromAsync() to check chunk boundaries:
// they use read(), which may join chunks waiting in the stream's buffer
// (strings on every Node version, Buffers on some versions such as 22).
function collect(stream) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        stream.on('data', (chunk) => chunks.push(chunk));
        stream.on('end', () => resolve(chunks));
        stream.on('error', reject);
    });
}

module.exports = { collect };
