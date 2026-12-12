const briefs = [
  {
    aim: 'Let one file reveal the project boundary.',
    audience: 'A platform engineer deciding whether a separate OAuth client gives an app enough isolation.',
    mood: ['Carbon at dusk', 'Precision instrument', 'Quiet depth'],
    voice: 'Ask a direct question, then report the evidence. “B found the ID. Check C before drawing a conclusion.”',
    type: 'Set the question in bold system sans. Emphasise the file in italic. Give A, B and C equal weight.',
    composition: 'Give the map three fifths of the frame. Keep the next action beside it and the latest finding underneath.',
    imagery: 'Draw two isometric platforms in SVG. Place A and B on mint, C on amber. Keep the file above A and both platform edges in view.',
    motion: 'Settle the file onto A after creation. Trace each checked route once. Preserve the result symbols with reduced motion.',
    do: [
      'Let a tap on any client explain its role.',
      'Repeat each map result in a text legend.',
      'Call the comparison inconclusive if C finds the ID.'
    ],
    avoid: [
      'Moving the file to a reader',
      'Using glow alone to signal visibility',
      'Treating a visible ID as proof of content access'
    ],
    test: 'Run Unexpected visibility on an iPad. Ask the engineer to point to the control and explain why the result is inconclusive.'
  },
  {
    aim: 'Make the next tap easy to predict.',
    audience: 'A first-time visitor trying the experiment on a tablet before deciding whether to adopt the tool.',
    mood: ['Soft iris', 'Sunlit glass', 'Patient guidance'],
    voice: 'Lead with a familiar verb and name the effect. “Read usage again” tells the visitor exactly what happens next.',
    type: 'Use a generous, regular-weight serif for the current task. Keep explanations in 17 px sans and actions in bold sentence case.',
    composition: 'Frame one decision with a five-step guide and a single illustration. In portrait, keep the action within reach above the artwork.',
    imagery: 'Centre the mint glass folder in glass.webp at its full 1672 × 941 ratio. Protect the amber cube above the tab. Keep copy off the highlights.',
    motion: 'Advance the step marker on completion. Fade in the new instruction while the folder stays still.',
    do: [
      'Say that the run is simulated before the first tap.',
      'Explain each step on demand.',
      'Offer a read-only retry when storage lags.'
    ],
    avoid: [
      'Asking for an account to try the demo',
      'Advancing on a timer',
      'Creating another sample on retry'
    ],
    test: 'Give a new visitor the Delayed storage reading scenario. Before they retry, ask how many samples will exist afterwards. Verify one in the log.'
  },
  {
    aim: 'Make every file earn its place in cleanup.',
    audience: 'An operations lead checking which of two identically named files belongs to the current run.',
    mood: ['Lagoon blue', 'Office daylight', 'Orderly records'],
    voice: 'Use precise, reassuring language. “A creation receipt ties this ID to the run.”',
    type: 'Use medium-weight sans for filenames, regular labels and monospaced IDs. Allow long IDs to wrap in full.',
    composition: 'Place the filtered inventory beside the selected record. Separate inspection from the action strip with a rule.',
    imagery: 'Pair a teal and indigo inventory ring with two labelled counts. Draw a lock on protected rows and a tick on run files.',
    motion: 'Update the ring when counts change. Keep row positions stable during inspection and switch selection immediately.',
    do: [
      'Show the source run and ID together.',
      'Keep protected files available for inspection.',
      'List each eligible ID again before confirmation.'
    ],
    avoid: [
      'Inferring ownership from a filename',
      'Letting a filter change the cleanup plan',
      'Hiding a failed removal behind a success total'
    ],
    test: 'After creating the probe, ask the operator to identify both probe.json files by ID. Open cleanup and verify only the newer ID appears.'
  },
  {
    aim: 'Put each observation beside the operation that produced it.',
    audience: 'A developer evaluating which API calls to reuse in a fork and how to handle delayed quota readings.',
    mood: ['Ink black', 'Signal yellow', 'Technical candour'],
    voice: 'Use exact method names and plain outcomes. “GET storageQuota” followed by “No change yet” leaves room for a later reading.',
    type: 'Set verbs, paths and replies in system mono. Align arguments in columns, wrap long values and reserve sans for guidance.',
    composition: 'Keep a narrow operation list beside the request and response. Give execution its own strip below the inspector.',
    imagery: 'Divide the black display into five labelled signal bands. Mark the selected operation in yellow and completed steps with ticks.',
    motion: 'Pulse the selected band once on inspection. Keep code still and selectable throughout the run.',
    do: [
      'Label every request as simulated.',
      'Let developers inspect a step without running it.',
      'Link to the pinned module and its manifest.'
    ],
    avoid: [
      'Showing credentials in examples',
      'Implying the signal graphic measures latency',
      'Presenting a local cleanup preview as an API call'
    ],
    test: 'Ask a developer to inspect cleanup before creating a file. They should find zero eligible IDs and an unchanged event log.'
  },
  {
    aim: 'Keep the prediction and the evidence on the same page.',
    audience: 'A facilitator running a design review who needs a printable record colleagues can interpret later.',
    mood: ['Warm clay', 'Natural paper', 'Scientific curiosity'],
    voice: 'Write like a careful observer. “Does a project set the boundary?” invites a prediction before revealing the result.',
    type: 'Use a large serif headline with an italic subject. Set observations in sans and the run number in a modest monospace byline.',
    composition: 'Open with a dated or numbered record. Pair the question and prediction with an observation grid. Stack them in reading order on narrow screens.',
    imagery: 'Run a terracotta contour engraving across the measure. Three lettered pins echo the clients. Keep the rules fine enough for a monochrome print.',
    motion: 'Draw the dotted route once on entry. Keep every observation legible in a still frame and on paper.',
    do: [
      'Keep the prediction visible as evidence arrives.',
      'Distinguish unchecked clients from missing IDs.',
      'Print the simulation label, run ID and limits of the finding.'
    ],
    avoid: [
      'Grading a prediction as a pass or fail',
      'Claiming one run establishes isolation',
      'Printing buttons or navigation'
    ],
    test: 'Predict “B only” and run Neither client sees it. Give the printout to a colleague and ask them to distinguish the prediction from both observations.'
  }
]
