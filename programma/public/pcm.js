// Παίρνει τον ήχο όπως έρχεται από το μικρόφωνο και τον στέλνει στη σελίδα.
registerProcessor('pcm', class extends AudioWorkletProcessor {
  process([input]) {
    if (input[0]) this.port.postMessage(input[0].slice());
    return true;
  }
});
