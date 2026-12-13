# CSCapstone

This is Enigma Escape Rooms, a collaborative problem solving escape experience for showing how humans collaborate with an A.I. assistant available

On the game page, clicking the robot for the selected AI mode opens its
full-height chat panel and focuses a message box. The message area scrolls
when its content exceeds the standard space, and the welcome message appears
beside a miniature robot. Closing and reopening the panel preserves it until the page is reloaded.
Close the panel with its close button or Escape.
No robot is shown in No A.I. mode.

To use the chat assistant, install the Python packages required by
`src/ai/enigma_rag_ai.py` and set `api_key` in the project-root `.env` file.
Start `npm run ai` in one terminal and `npm run dev` in another. Open the Vite
address and select **Start** to open player setup. Enter different numeric IDs
for the two players and choose Full AI, Collaborative A.I., or No A.I.
**Confirm setup** opens the maze on the shared `pages/game.html` page. **Cancel**
or Escape closes the setup menu.

# Game Overview

The game is a two-player STEM-based escape room where players work together to complete different challenges. Player 1 wears a red shirt and uses W/A/S/D to move, while Player 2 wears a blue shirt and uses the arrow keys. The game uses Three.js and Rapier Physics to handle player movement and collisions between players, walls, and other objects throughout the rooms.

An internet connection is required since the Rapier Three.js addon loads its physics library from a CDN.

## Player Controls

| Action | Player 1 (Red) | Player 2 (Blue) |
|---|---|---|
| Movement | W/A/S/D | Arrow Keys |
| Interact / Pick Up | E | M |
| Secondary Interaction | Q | N |
| Adjust Equipment | A/D | Left/Right Arrow Keys |

## Maze and Room Progression

Both players will start in the maze, where they will have access to three different rooms that can be completed in any order. To enter a room, the players will walk up to its door, which will automatically open, allowing them to walk through.

Once a room is completed, both players will be returned to the maze in front of the room they just completed. The lights of the completed room will turn off, and its door will remain closed.

Once all three rooms are completed, the purple door on the right side of the maze will open, giving the players access to the River Crossing, which is the final challenge.

The players can also navigate between rooms using the number keys, as long as the room is unlocked.

- 1 - Maze
- 2 - Resonance Lab
- 3 - Demolition Lab
- 4 - Climate Chamber
- 5 - River Crossing

Selecting Finish Room will return the players to the game without marking the room as completed. Using it in the maze will open the completion page. Starting a new game will reset all room progress.

## Break the Wall (Demolition Lab)

In the Demolition Lab, the players will be stuck in a room with a crane, different materials for a wrecking ball, three different chain lengths, and a breakable ruby wall blocking the exit.

The main objective of this room is to teach the players how mass, momentum, and pendulum motion can affect the impact of a wrecking ball.

To change the material of the wrecking ball, the players will walk up to one of the material cubes, pick it up using E or M, and bring it over to the gray scanner platform. Scanning the first cube will create the wrecking ball, and scanning any additional cubes will change its material. Players can also return a cube to the table using the same interaction key.

The wrecking ball will initially spawn on the small table underneath the crane without a chain attached. The players will have the option of using a short, medium, or long chain. To attach or change the chain, the crane must be positioned above the table, and the player must walk up to the chain they want to use and interact with it.

To operate the crane, the player will walk up to the blue crane controller and press E or M. Player 1 will use A and D to move the crane, while Player 2 will use the left and right arrow keys. Pressing the interaction key again will allow the player to leave the controller. Both players must be clear of the crane before it can be operated.

To complete the challenge, the players will need to use the steel wrecking ball with the medium-length chain and swing it into the ruby wall. Once the wall is broken, the players will be able to walk onto the raised platform and through the exit, completing the room and returning them to the maze.

Temporary messages throughout the room will disappear after five seconds.

## Climate Chamber

In the Climate Chamber, the players will be given three different materials to construct a shelter around Victor. The objective of this room is to keep Victor's displayed temperature between 97 and 99 degrees Fahrenheit as the temperature of the room increases.

The main purpose of this room is to teach the players about heat transfer, insulation, solar radiation, and how different materials react to heat.

The three available materials are:

- Black plastic
- Silver-white aluminum
- Tan cloth

The players will walk up to a pile of materials and press E or M to pick up a piece. They will then carry the material to the section of the shelter they want to build and press the same key to place it.

The shelter consists of six different sections:

- Two roof sections
- Two back wall sections
- One left wall section
- One right wall section

Any material can be placed in any open section, allowing the players to experiment with different combinations. Players can return materials to their original piles or remove the last placed material by interacting with the shelter while not carrying anything.

To correctly build the shelter, the players will need to use two aluminum sheets for the roof, cloth for both side walls, and two plastic tarps for the back wall.

Victor will remain visible through the shelter, and his head will change colors depending on his temperature.

- Blue - Below 97°F
- Green - Correct shelter built
- Red - Above 99°F

The outdoor temperature will start at 80°F and increase by 2°F every minute until it reaches 99°F. Both the outdoor temperature and Victor's temperature will be displayed separately.

The temperature system takes into consideration the outdoor temperature, sunlight, material coverage, reflection, absorption, and insulation. Aluminum reflects more sunlight, dark plastic absorbs more heat, and the walls of the shelter reduce air exchange.

Once the correct shelter is built, Victor's head will turn green, and the exit door will open. Removing a piece of the shelter will cause the door to close again.

The temperature system is a simplified simulation designed for the challenge and is not intended to accurately calculate a person's actual body temperature.

Reference: https://www.energy.gov/energysaver/design/energy-efficient-home-design/cool-roofs

## Shatter Sound (Resonance Lab)

In the Resonance Lab, the players will be stuck in a room with a speaker, a water tank, a frequency tuner, two pressure pads, and a piece of glass blocking the exit.

The main purpose of this room is to teach the players about sound waves, amplitude, frequency, and resonance, and how they can affect different objects.

Sound is simulated visually throughout the room, meaning no actual audio is generated.

### Pressure Pads

There are two raised pressure pads located in the front corners of the room. Each player will need to stand on a separate pressure pad to activate the speaker.

Both players must remain on their pressure pads for the speaker to continue producing vibrations. If either player steps off, the speaker will stop driving the vibrations.

### Water Tank and Amplitude

The players will be able to adjust the amplitude of the sound wave by increasing or decreasing the amount of water in the water tank.

To increase the water level, the player will walk up to the blue valve and press E or M. To decrease the water level, the player will interact with the yellow valve.

The water level will change in increments of 10%, with each increment changing the simulated sound pressure level by 6 dB.

- Empty - No sound pressure
- 10% - 81 dB
- 50% - 105 dB
- 60% - 111 dB
- 100% - 135 dB

The blue screen will display a visual representation of the amplitude of the sound wave, along with its current decibel level.

### Frequency Tuner

The players will be able to adjust the frequency of the sound wave by interacting with the yellow frequency tuner.

Player 1 will use A and D to adjust the tuner, while Player 2 will use the left and right arrow keys. Pressing E or M again will allow the player to leave the tuner. Only one player can operate the tuner at a time.

The frequency can be adjusted between 300 and 900 Hz in increments of 5 Hz. The yellow screen will display the changes in the spacing of the waves along with the current frequency.

Both the frequency and amplitude settings will remain visible even when the speaker is not activated.

### Completing the Challenge

To complete the challenge, the players will need to adjust both the frequency and amplitude to the correct values and then return to the pressure pads to test their settings.

The glass will break under the following conditions:

- The frequency is between 570 and 630 Hz.
- The sound pressure level is between 108 and 112 dB.
- Both players remain on their pressure pads long enough for the vibrations to build up.

The intended frequency is 600 Hz, with a water level of 60%, producing a simulated sound pressure level of 111 dB.

If either setting is outside of the required range, the glass will not break. Any remaining vibrations will gradually decrease once the speaker is deactivated or the settings are changed outside of the required range.

Once the glass reaches its breaking point, it will shatter, allowing the players to access the exit. Approaching the exit will automatically complete the room and return both players to the maze.

There are no puzzle hints or target frequency values displayed to the players.

### Physics Implementation

The room uses a simplified resonance model based on the relationship between sound pressure, frequency, and vibration.

The sound pressure is calculated using:

pRMS = 20e-6 * 10^(SPL/20)

The modeled strain approaches:

strain = pRMS / fracturePressure

The fracture pressure is set to 80% of the pressure at 108 dB.

The response envelope is based on:

Q / (pi * f0)

Q = 120

f0 = 600 Hz

The glass will break once the normalized strain reaches 1.

The frequency tolerance, decibel limitations, water-to-amplitude relationship, and visual vibrations have been simplified to make the challenge more playable. Actual glass resonance and fracture depend on the material, geometry, damping, structural support, and imperfections within the glass. The upper decibel limit is a gameplay requirement rather than an actual physical limitation.

Reference: https://openstax.org/books/university-physics-volume-1/pages/15-6-forced-oscillations

## River Crossing

In the River Crossing, the players will be stuck in a room with two rivers flowing in opposite directions, an island between the two rivers, a gem, and different materials that can be used to construct a raft.

The main objective of this room is to teach the players about buoyancy, density, weight distribution, stability, friction, and rotational motion.

The players will have access to the following materials:

- Wood planks
- Foam planks
- Metal sheets
- Rope
- Logs

To construct the raft, the players will need to pick up materials using E or M and bring them to the workbench located next to the first dock. Interacting with the workbench will attach the materials to the raft.

The players can use Q or N to change which side the foam is placed on, select installed materials to remove, or change which side of the raft they are standing on.

Both players will need to board the raft before pressing T to test their design and cross the first river. If the raft fails the test, the players will be able to make changes to their design without losing any materials.

Once the players reach the middle island, they will need to use six logs to construct a path that will allow them to roll the raft across the island to the next dock.

The players will pick up the logs using E or M and rotate them using Q or N. A translucent preview will show where each log will be placed. The players can also use Q or N to select between nearby logs when they are not carrying one.

Once the logs are correctly positioned, the players will press T to test their arrangement. Both players will then need to interact with the raft to push it across the logs.

After reaching the second dock, both players will need to board the raft again and cross the second river. Once they reach the other side, they will need to carry the gem from the raft to the final pedestal to complete the challenge.

The players can press H throughout the challenge to receive progressive hints. They can also freely walk across the docks and stationary wooden platforms without needing to board the raft.

- Increase stream sizes
- Staggered docks for puzzle flow.
- Three materials for buillding.
- Log scattered across middle island for log roll,
- Gem glows (its own light source) and lights up corresponding pedestal lights.
- Added hydromills and trees for room edges.
- Three trees line each bank on both sides; physics boundaries keep players
  inside the outdoor room.

The objective is to use the materials to build a raft that can float and support both players and the gem.
There is different materials to use, once users get the raft built they will take it to the dock, use the
river to get to an island. Once at that island they must arrange all six scattered logs in two rows of three
as rollers to get their raft across. Delivering the gem to the final pedestal starts the escape sequence.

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
