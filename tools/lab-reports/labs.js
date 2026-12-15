// Lab reports and math activities by topic. Both use the same student and teacher pages engine.
//   LAB_TOPICS:  the Lab Reports tab of the site's index (students) and teacher.html (unlisted)
//   MATH_TOPICS: the Math Activities tab of the site's index and math_teacher.html (unlisted)
// Add an experiment or activity here and it appears on both pages.
//   student: the page pairs fill in during the lab
//   teacher: the consolidated class results for the same experiment
const LAB_TOPICS = [
  {
    // Done before the lab it prepares; reports go to the same sheet, under their own id
    name: 'Prelabs', icon: '📋',
    labs: [
      {
        id: 'prelab-equilibrium-temperature', icon: '☕', title: 'Equilibrium Temperature Prelab',
        desc: 'Before the lab: why the heat lost by the hot water equals the heat gained by the cold water. Concept questions, Q = m·c·ΔT calculations and a first prediction.',
        student: 'prelabs/equilibrium_temperature_prelab.html',
        teacher: 'prelabs/equilibrium_temperature_prelab_teacher.html',
      },
    ],
  },
  {
    name: 'Mechanics', icon: '⚙️',
    labs: [
      {
        id: 'hookes-law', icon: '🧪', title: "Hooke's Law",
        desc: 'Hang masses from a spring, measure the stretch, and find the spring constant k. Predict, discuss and test your model.',
        student: 'mechanics/hookes_law_lab.html',
        teacher: 'mechanics/hookes_law_teacher.html',
      },
      {
        id: 'falling-cone', icon: '🔻', title: 'Falling Cone',
        desc: 'Film a paper cone falling inside a 1-meter tube and track it with the Video Tracker. Find its velocity with two methods and decide if the motion is uniform.',
        student: 'mechanics/falling_cone_lab.html',
        teacher: 'mechanics/falling_cone_teacher.html',
      },
      {
        id: 'falling-energy', icon: '🪂', title: 'Energy in a Fall',
        desc: 'Film a paper cone falling in a tube and a ball in free fall, and get their K vs t and Ug vs t graphs with the Video Tracker. Decide what happens with K when the system is the falling object, and with Ug when the system includes the Earth: are there transformations? transfers?',
        student: 'mechanics/falling_energy_lab.html',
        teacher: 'mechanics/falling_energy_teacher.html',
      },
      {
        id: 'net-force-rest', icon: '⚖️', title: 'Net Force at Rest',
        desc: 'Hold a ring at rest with two spring scales and a hanging mass. Measure the forces and their angles in a photo, decompose each force, and find the net force on the ring.',
        student: 'mechanics/net_force_rest_lab.html',
        teacher: 'mechanics/net_force_rest_teacher.html',
      },
      {
        id: 'buoyancy', icon: '🚢', title: 'Buoyant Force',
        desc: 'Lower a marked cylinder into your group\'s liquid on a balance and find how the buoyant force grows with the volume under the liquid. Then compare every group\'s liquid to find how it depends on density.',
        student: 'mechanics/buoyancy_lab.html',
        teacher: 'mechanics/buoyancy_teacher.html',
      },
      {
        id: 'centripetal', icon: '🌀', title: 'Centripetal Force',
        desc: 'Swing a light mass in a circle on a string that runs through a tube to a heavier hanging mass. Keep the speed constant, time 10 laps and measure the radius at several sizes. Then the class puts every group\'s numbers together to find how the force depends on mass, speed and radius.',
        student: 'mechanics/centripetal_lab.html',
        teacher: 'mechanics/centripetal_teacher.html',
      },
      {
        id: 'circles-class', icon: '🎠', title: 'Going in Circles',
        desc: 'After the centripetal lab: four interactive stations. Feel how the pull changes with radius and period, redo the lab and take it apart until F = mv²/r appears, put the Moon and satellites on an invisible rope, and watch centrifugal force appear only for the rider on a turntable. Your teacher sees each pair\'s progress live.',
        student: 'mechanics/circular_motion_class.html',
        teacher: 'mechanics/circular_motion_class_teacher.html',
      },
      {
        id: 'energy-bars-class', icon: '📊', title: 'Energy Bar Charts',
        desc: '80 minutes of work on your own, in five sections that open in order: a warm-up, elastic energy (F = kΔx, Ue = ½kΔx²), energy bar charts where you choose the system, conservation of energy problems and an exit ticket. Every activity is checked, and your teacher sees your progress live.',
        student: 'mechanics/energy_bars_class.html',
        teacher: 'mechanics/energy_bars_class_teacher.html',
      },
      {
        id: 'force-components-class', icon: '📐', title: 'Force Components',
        desc: 'Science 8 · 45 minutes in five sections that open in order: a right-triangle warm-up, a force-triangle explorer, single forces to split into horizontal and vertical parts with sin and cos, and free-body diagrams whose forces you list in a table of components. It ends with an exit ticket. Every activity is checked, and your teacher sees your progress live.',
        student: 'mechanics/force_components_class.html',
        teacher: 'mechanics/force_components_class_teacher.html',
      },
      {
        id: 'force-class', icon: '💪', title: 'Measuring Force',
        desc: '70 minutes of work on your own, in seven stations. Take a bathroom scale to the Moon, see forces as interactions, make 1 N on an air track, compare newtons and kilograms-force, open up a dynamometer, and read it with its uncertainty, without parallax or zero errors. It ends with an exit check. Your teacher sees each pair\'s progress live.',
        student: 'mechanics/measuring_force_class.html',
        teacher: 'mechanics/measuring_force_class_teacher.html',
      },
      {
        id: 'circles-test', icon: '📝', title: 'Going in Circles · Pair Test',
        desc: '16 questions and one written answer on circular motion, done in pairs on one device. Discuss, agree, hand in, and then see your score with the explanations.',
        student: 'mechanics/circular_motion_test.html',
        teacher: 'mechanics/circular_motion_test_teacher.html',
      },
    ],
  },
  {
    name: 'Thermal physics', icon: '🌡️',
    labs: [
      {
        id: 'equilibrium-temperature', icon: '☕', title: 'Equilibrium Temperature',
        desc: 'Mix hot and cold water and predict the final temperature with Q = m·c·ΔT. Test the model in two trials and track where the energy went.',
        student: 'thermal-physics/equilibrium_temperature_lab.html',
        teacher: 'thermal-physics/equilibrium_temperature_teacher.html',
      },
    ],
  },
  {
    name: 'Electricity', icon: '⚡',
    labs: [
      {
        id: 'equipotential', icon: '🗺️', title: 'Equipotential Lines',
        desc: 'Build four arrangements of copper electrodes on conductive paper, find the points at 1 V, 2 V … 8 V with a voltmeter and map them. Join them into equipotential lines, predict the electric field, then draw it with the rule.',
        student: 'electricity/equipotential_lab.html',
        teacher: 'electricity/equipotential_teacher.html',
      },
      {
        id: 'capacitance', icon: '🔋', title: 'Parallel-Plate Capacitor',
        desc: 'Make a capacitor with two metal plates and sheets of paper, and measure C with the multimeter. Change the separation, the overlap area and the material between the plates (glass, plastic, fabric…). Then the class puts every group\'s plates on one line: C = κε₀A/d.',
        student: 'electricity/capacitance_lab.html',
        teacher: 'electricity/capacitance_teacher.html',
      },
      {
        id: 'resistivity', icon: '🧲', title: 'Resistivity',
        desc: 'Measure R at several lengths of graphite and metal bars with an ohmmeter, and their diameter with a caliper (with vernier practice). Find ρ from the slope of R vs L, identify the materials, and find out why the metal bars are too small for the ohmmeter to measure.',
        student: 'electricity/resistivity_lab.html',
        teacher: 'electricity/resistivity_teacher.html',
      },
      {
        id: 'series-parallel', icon: '🔀', title: 'Series & Parallel Resistors',
        desc: 'Read the color codes of three resistors and measure them with the ohmmeter. Connect them in series, in parallel and combined on a breadboard: calculate the equivalent resistance and measure it with the ohmmeter. Each combination is also built in Circuit Lab, inside the report, with a simulated ohmmeter, and the teacher sees every simulated circuit.',
        student: 'electricity/series_parallel_lab.html',
        teacher: 'electricity/series_parallel_teacher.html',
      },
    ],
  },
];

const MATH_TOPICS = [
  {
    name: 'PreCalculus', icon: '📐',
    labs: [
      {
        id: 'rational-functions', icon: '📈', title: 'Rational Functions',
        desc: 'AP Precalculus 1.7–1.12: end behavior, zeros, vertical asymptotes, holes, long division and transformations, with instant feedback and live graphs. Then build your own rational function.',
        student: 'precalculus/rational_functions_lab.html',
        teacher: 'precalculus/rational_functions_teacher.html',
      },
      {
        id: 'pc-transformations-desmos', icon: '🎚️', title: 'Transformations with Desmos',
        desc: 'AP Precalculus 1.12 self-study guide: put a slider a in Desmos and find out yourself what f(x) + a, f(x + a), a·f(x) and f(ax) do to a graph and to its points. Then combine them.',
        student: 'precalculus/transformations_desmos_lab.html',
        teacher: 'precalculus/transformations_desmos_teacher.html',
      },
    ],
  },
  {
    // One practice page for every set: ?set= picks the 10 questions from precalculus/practice_sets.js
    name: 'PreCalculus · Unit 1 practice', icon: '✏️',
    labs: [
      ['1.7', '↔️', 'End Behavior', 'Limits at ±∞, horizontal and slant asymptotes, and how the degrees decide the end behavior.'],
      ['1.8', '🎯', 'Zeros', 'Zeros of rational functions, canceled factors, sign of r(x), and touching or crossing the x-axis.'],
      ['1.9', '📏', 'Vertical Asymptotes', 'Where they are, and whether r(x) goes to +∞ or −∞ on each side.'],
      ['1.10', '⭕', 'Holes', 'Common factors, the coordinates of a hole, and a hole versus an asymptote.'],
      ['1.11', '🔁', 'Equivalent Representations', 'Factoring, polynomial long division, slant asymptotes and the binomial theorem.'],
    ].map(([set, icon, title, desc]) => ({
      id: 'pc-' + set.replace('.', '-'), icon, title: `${set} ${title}`,
      desc: `10 questions with instant feedback. ${desc}`,
      student: 'precalculus/practice_lab.html?set=' + set,
      teacher: 'precalculus/practice_teacher.html?set=' + set,
    })),
  },
];
