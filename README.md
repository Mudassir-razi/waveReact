<h1>WaveReact</h1>
WaveReact is a react based web app to draw digital waveforms using JSON like data structure. It's identical to wavedrom editor, which is absoulutely great, but lacks certain feature. WaveReact tries to overcome those lackings. 

Some additional features available in WaveReact are-
* More flexibility: you can change the color, line width of your waves, super essential when dealing with a crowd of signals. 
* Keep tracking: Signal names don't fly off when the waveforms are enormous. They tend to stick on one place, in front of you. Cause They love you!
* Uppercase `P`, `N`, `H`, and `L` add a small arrow to the edge. Their lowercase forms draw the same trace without an arrow. Dot continuations draw without arrows.
* A comma in `name` creates a differential pair. `name: "a,b"` labels both traces, `name: "a,"` labels the source, and `name: ",b"` labels the complement. The inverted trace is dashed and muted.
* `phase: 0` leaves the trace at its original position. `phase: 5` shifts it right by half a cycle, and `phase: 10` shifts it right by a full cycle. The shift follows the row's `scale` and applies to both traces and any bus labels.
* Patterns — in the data field, ud(1,5) produces 1, 2, 3, 4, 5. Use an optional step as in ud(1,5,3), or change the base with b (binary), o (octal), or x/h (hexadecimal). Use d as the first letter to count down. Mix counters with literal labels in a comma-separated string or list. The older semicolon separator is supported inside counters.
* Reapetiting waves: Have some common pattern in waves? add them like ('pattern', repetition). No string concatenation or anything. 
* Auto-formatting: Well, try it out. You'll like it. It alings the key parameters vertically so they look nice (aesthetic, dude!).
* Tabs: Tabs are essesntial. You can now have all the signals of a project in one single window, one file. Neat.
* Dark mode: A treat for your eyes. You're welcome. 

:)

Visit: https://mudassir-razi.github.io/waveReact/


Feedback: mudassirrazi@gmail.com
