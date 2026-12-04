/** Call sounds, synthesised so there are no audio files to ship. */

const PATTERNS = {
  // [frequency in Hz, start and length in seconds], repeated every `every` seconds
  ringtone: {
    every: 2,
    notes: [
      [660, 0, 0.18],
      [880, 0.2, 0.18],
      [660, 0.45, 0.18],
      [880, 0.65, 0.18],
    ],
  },
  dialing: { every: 4, notes: [[425, 0, 1]] },
};

/** Starts a repeating sound and returns the function that stops it. */
export function playTone(kind: keyof typeof PATTERNS) {
  const context = new AudioContext();
  const { every, notes } = PATTERNS[kind];
  const volume = kind === "ringtone" ? 0.2 : 0.08;

  const play = () => {
    // browsers keep audio suspended until the page has been interacted with
    if (context.state !== "running") return void context.resume();
    for (const [frequency, start, length] of notes) {
      const at = context.currentTime + start;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.02);
      gain.gain.setValueAtTime(volume, at + length - 0.02);
      gain.gain.linearRampToValueAtTime(0, at + length);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + length);
    }
  };

  void context.resume().then(play, () => undefined);
  const timer = setInterval(play, every * 1000);
  return () => {
    clearInterval(timer);
    void context.close();
  };
}
