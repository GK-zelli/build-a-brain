# Build a Brain

A small brain that learns to match colours, running entirely in your browser.

It is not a metaphor. There are neurons, there are synapses between them, and
the synapses change according to a rule a neuroscientist wrote down in 1949:
**neurons that fire together, wire together**. No backpropagation, no training
framework, no maths beyond multiply-and-add.

**[Open it →](https://gk-zelli.github.io/build-a-brain/)**

Or download this folder and double-click `index.html`. There is nothing to
install, no build step, and it does not need the internet.

## What to try

1. **Press Train.** The lines from the middle to the right are synapses being
   strengthened, live. Watch the score climb.
2. **Read the brain map.** Middle row is what the brain says, bottom row is
   the right answer. When they match, it has learned the rule.
3. **Ask it a colour** with the picker.
4. **Damage it.** Push the lesion slider to 40%, then 80%. It gets *worse*, it
   does not *crash*. That is not how normal software behaves, and it is the
   most interesting thing here.

## What the screen is showing you

- **Left column** — input neurons. The colour, spread across many neurons
  instead of stored in one place. Real brains do this too.
- **Middle, two blobs** — the thinking neurons. The top blob handles colour,
  the bottom handles brightness; your visual system is split the same way.
  Only the loudest few may fire at once, the rest are silenced by their
  neighbours.
- **Right column** — output neurons. The answer.
- **The lines** — synapses. The bright ones are strong. Training is nothing
  more than these numbers changing.

## Looking inside

Three panels open from the **Look inside** box. None of them change the brain
— they re-do its thinking and show the working out.

- **Zoom into a neuron** — pick one neuron and walk through, one slow step at
  a time, everything it does with what it hears.
- **Send your own signals** — drag the 28 input neurons by hand and push your
  own signal through, stage by stage.
- **Fire a real neuron** — a live simulation of the *biology*, in three acts:

  1. **Inside a real neuron.** A real action potential, using the equations
     Hodgkin and Huxley measured in 1952 and won a Nobel Prize for. Push
     current in and watch sodium channels snap open, the voltage run away to
     +40 mV, potassium drag it back down, and the neuron go briefly deaf. The
     spike is the same height however hard you push it — that is the point.
  2. **Real neuron vs AI neuron.** The same job done as arithmetic. It ends on
     the plot that joins them: an AI neuron's output number is standing in for
     a real neuron's **firing rate**. The real curve snaps on at about 50 Hz
     and then flattens off, because ion channels need time to recover;
     `max(0, Σ)` starts at zero and rises for ever.
  3. **The link between two neurons.** A real synapse, vesicle by vesicle —
     calcium in, transmitter across a 20 nm gap, receptors open. It fails most
     of the time, on purpose. Underneath, the same link in this brain: one
     number, which never fails and never waits.

Nothing in the biology is decorative. The resting potential, the threshold,
the refractory period and the firing rate all fall out of the Hodgkin–Huxley
equations rather than being drawn on, and the firing-rate curve in act 2 is
measured by simulating the neuron at twenty different currents.

## Make it your own

Everything you can change lives in `config.js` — how many neurons, how
sparsely they are wired, how many may fire at once, how fast it learns,
whether it forgets. Change a number, save, **refresh the browser**, train
again. That loop takes about three seconds.

| file | what it is |
|---|---|
| `config.js` | every decision about the brain lives here |
| `colors.js` | the colour maths and the six puzzles |
| `brain.js` | the neurons, the synapses, and Hebb's rule |
| `viz.js` | the drawing |
| `lab.js` | the zoom and signal panels |
| `spike.js` | the neuron firing simulator |
| `app.js` | the buttons |

## A note on the score

Some of the six colour puzzles in `colors.js` are *supposed* to be hard. The
`triadic` one has two equally correct answers and no way to choose between
them, so the brain averages them and produces a colour that is neither —
about 60° of hue error at 51% confidence. That is not a bug. The same
averaging failure turns up in models a great deal larger than this one.
