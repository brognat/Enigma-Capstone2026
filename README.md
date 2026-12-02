# CSCapstone

This is Enigma Escape Rooms, a collaborative problem solving escape experience for showing how humans collaborate with an A.I. assistant available

On the game page, clicking the robot for the selected AI mode opens its
full-height chat panel and focuses a message box. The message area scrolls
when its content exceeds the standard space, and the welcome message appears
beside a miniature robot. Closing and reopening the panel preserves it until the page is reloaded.
Close the panel with its close button or Escape.
No robot is shown in No A.I. mode.

Run `npm run dev`, open the displayed address, and select **Start** to open
player setup. Enter different numeric IDs for the two players and choose Full
AI, Collaborative A.I., or No A.I. **Confirm setup** opens the maze on the
shared `Game.html` page. **Cancel** or Escape closes the setup menu.


- Maze: `Game.html`
- Red — Climate Chamber: `Game.html?room=climate`
- Yellow — Demolition Lab: `Game.html?room=demolition`
- Blue — Resonance Lab: `Game.html?room=resonance`
- Purple — River Crossing: `Game.html?room=river`

In a challenge room, **Finish room** returns to the maze. In the maze it opens
the completion page.

## Team Members
- [Wander Brito Martinez](https://github.com/britomartinw) | Team Lead, Backend Lead, Technical Lead
- [Todd Brogna](https://github.com/brognat) | Database Engineer, AI Lead, Lead Communicator
- [Erik Fudge](https://github.com/EFudge1218) | Full Stack Developer

## Documentation
- [Project Proposal](https://drive.google.com/file/d/1Sc7_f9G91HDs61mL34WOrw8-cj4ng9cL/view?usp=sharing)
- [Team Charter](https://docs.google.com/document/d/1F6Tn9FQu4P8WYkxtc_jBd3NQGcFn8eIklOzBdr9m440/edit?usp=sharing)
- [Requiremtns](https://docs.google.com/document/d/1CeLWWToCdkAvKGjyRuVgA_jvnAEEmvq6quB3GkGn3q0/edit?usp=sharing)

## Sources
- Physics Engine - [Rapier](https://rapier.rs/) by [dimforge](https://github.com/dimforge)
- [PhyscisEngine.js](src/game/core/PhysicsEngine.js) - Adapted from [Rapier Basic](https://github.com/mrdoob/three.js/blob/master/examples/physics_rapier_basic.html)
- [PlayerController.js](src/game/core/PlayerController.js) and [Player.js](src/game/core/Player.js) - Adapted from [Rapier Character Controller](https://github.com/mrdoob/three.js/blob/master/examples/physics_rapier_character_controller.html)
