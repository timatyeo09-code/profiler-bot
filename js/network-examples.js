// Fictional practice cases. Each reference points to a numbered note in the same case.
window.BILNetworkExamples = [
  {
    id: 'sam',
    title: 'Sam · Friday’s handover',
    notes: [
      'In supervision, Sam answers straight away about the first two handovers.',
      'The supervisor asks, “What happened at Friday’s handover?”',
      'Sam pauses for six seconds, turns back two pages and points to a date.',
      'Sam asks, “Friday? Which one do you mean?”',
      '“I covered both shifts on Friday. The morning and evening handovers were different.”',
      'Sam puts a finger on each entry. “I want to get the order right.”'
    ],
    agents: [
      {
        id: 'change',
        finding: 'Sam answered straight away twice, then paused for six seconds when the supervisor asked about Friday.',
        alternative: 'Turning back two pages takes time. We don’t know how much of the pause that accounts for.',
        question: 'What were you looking for when you turned back those pages?',
        refs: [1, 2, 3]
      },
      {
        id: 'priorities',
        finding: 'Sam says getting the order right matters and points to both entries.',
        alternative: 'Sam may want a specific starting point or time to check the sequence. Let Sam choose.',
        question: 'What would help you get the order right?',
        refs: [5, 6]
      },
      {
        id: 'axes',
        finding: 'The supervisor asks about one handover. Sam names two. Check where each person’s focus was.',
        alternative: 'Check what Sam expected to cover before drawing conclusions about openness from a pause.',
        question: 'What were you expecting us to cover when I said Friday?',
        refs: [2, 4, 5]
      },
      {
        id: 'consistency',
        finding: 'Sam mentions two shifts and points to two entries. We haven’t heard what happened on either shift yet.',
        alternative: 'The entries could record events in a different order from the one Sam remembers.',
        question: 'How does the order on the page compare with what you recall?',
        refs: [5, 6]
      },
      {
        id: 'language',
        finding: '“Which one” could mean a date or a handover. Sam goes on to name morning and evening.',
        alternative: 'The word “different” still leaves us guessing about what changed between the two.',
        question: 'When you say “different”, what stood out to you?',
        refs: [4, 5]
      },
      {
        id: 'safety',
        finding: 'We know there were two handovers. There’s no detail yet about anything the next shift needed to act on.',
        alternative: 'There may be nothing outstanding. Check each shift separately so a follow-up doesn’t get lost.',
        question: 'What, if anything, still needs attention from either shift?',
        refs: [5, 6]
      },
      {
        id: 'alternatives',
        finding: 'Sam points to a date before asking for clarification. Later, Sam points to two entries.',
        alternative: 'Sam might already know the date and be using the page to show why the question has two answers.',
        question: 'What did you want me to see on that page?',
        refs: [3, 4, 6]
      },
      {
        id: 'questions',
        finding: 'Sam has already explained “which one”. The supervisor still needs an account of each handover.',
        alternative: 'Let Sam pick the starting point. Finish one account before moving to the other.',
        question: 'Which handover would you like to talk me through first?',
        refs: [2, 5, 6]
      }
    ]
  },
  {
    id: 'jo',
    title: 'Jo · A quick yes',
    notes: [
      'Jo hears out the coach’s first three questions and writes a line after each answer.',
      'The coach asks, “Shall we put you down to lead the whole meeting next week?”',
      'Before the coach finishes, Jo puts the pen down and says, “Yes, yes. Let’s do that.”',
      'Jo points to the first item on the agenda, the team update.',
      'The coach writes “Lead whole meeting”. Jo turns the notebook round.',
      '“I meant I’d lead the first item. I thought you meant the update I’d prepared.”'
    ],
    agents: [
      {
        id: 'change',
        finding: 'Jo waited for three questions to finish. On the fourth, Jo answered before the coach finished speaking.',
        alternative: 'Jo may have recognised the topic early. We don’t know which words Jo heard before answering.',
        question: 'What did you hear me asking when you said yes?',
        refs: [1, 2, 3]
      },
      {
        id: 'priorities',
        finding: 'Jo names a task already prepared and says the decision was to lead the first item.',
        alternative: 'Preparation may matter to Jo. It could also be the simplest way to identify the item.',
        question: 'What matters to you about leading that update?',
        refs: [4, 6]
      },
      {
        id: 'axes',
        finding: 'The coach suggests a goal and Jo says yes twice. Jo later describes a smaller commitment.',
        alternative: 'A quick yes tells us little about suggestibility or compliance. Check the connection by comparing what each person heard.',
        question: 'How did you understand your part in the meeting?',
        refs: [2, 3, 6]
      },
      {
        id: 'consistency',
        finding: 'The written goal covers the whole meeting. Jo’s gesture and later words both point to the first item.',
        alternative: 'The mismatch could be in the coach’s record. Jo may have had the same task in mind throughout.',
        question: 'How would you put the goal in your own words?',
        refs: [4, 5, 6]
      },
      {
        id: 'language',
        finding: 'In “Let’s do that”, the word “that” leaves the task unnamed. Jo later calls it the prepared update.',
        alternative: 'Even “lead the first item” could mean giving the update or chairing the discussion as well.',
        question: 'What would leading that first item involve for you?',
        refs: [3, 4, 6]
      },
      {
        id: 'safety',
        finding: 'The notebook gives Jo a wider role than Jo describes. We don’t know who else has seen that wording.',
        alternative: 'It may still be a private draft. Check what Jo wants recorded before sharing anything.',
        question: 'What, if anything, would you like me to tell the team?',
        refs: [5, 6]
      },
      {
        id: 'alternatives',
        finding: 'Jo points to the update before the coach writes the goal. The clarification comes after the wording is on paper.',
        alternative: 'Seeing the words written down may have brought a misunderstanding to light.',
        question: 'What went through your mind when you saw what I’d written?',
        refs: [4, 5, 6]
      },
      {
        id: 'questions',
        finding: 'Jo has named the first item. The notes leave open where Jo wants to hand over to someone else.',
        alternative: 'A walk-through may make the boundary clearer than asking for another yes.',
        question: 'How do you see your part in the meeting coming to an end?',
        refs: [4, 6]
      }
    ]
  }
];
