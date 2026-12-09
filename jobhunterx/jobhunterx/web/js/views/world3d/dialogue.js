// Dialogue bank: scripted chats by kind, data talk with real numbers, mutters and shouts.
// ---------------------------------------------------------------------------------------------- conversations
// A line: [speaker (0 = the one who starts, 1 = the other), text, gesture?, face?, action?]
//   action: stomp | facepalm | turnaway | shove | bonk (knocks the listener over) | highfive | hug
// A script: { kind, lines, end? } — end: { type: 'makeup' | 'storm' | 'sulk' | 'chase' | 'sneak' | 'escape', who?, chaser? }
// {name} values come from the real run. Break talk never claims search progress.
const S_ = (kind, lines, end = null) => ({ kind, lines, end });
export const BANTER = [
  S_('banter', [[0, 'Chai or coffee?'], [1, 'Irani chai. Obviously.', 'Yes', 'happy'], [0, 'Osmania biscuits on the side?', null, 'surprised'], [1, 'Now we are talking!', 'ThumbsUp', 'love']]),
  S_('banter', [[0, 'Traffic on the ORR again today?'], [1, 'I live inside a laptop. Zero traffic.', 'Wave', 'proud'], [0, 'Must be nice.', null, 'jealous']]),
  S_('banter', [[0, 'Why do we read company boards directly?'], [1, 'Fewer applicants there — a real person reads them', 'Yes'], [0, 'Better than being one of a thousand', 'ThumbsUp', 'happy']]),
  S_('banter', [[0, 'Does applying early really matter?'], [1, 'Recruiters read the first batch. The rest… vibes.', 'Yes', 'wink'], [0, 'So fresh posts go up the ranking', 'ThumbsUp']]),
  S_('banter', [[0, 'Stand-up in five?'], [1, 'Only if there are samosas', 'Yes', 'wink'], [0, 'There are never samosas.', null, 'sad'], [1, 'Then I am never standing up.', null, 'proud']]),
  S_('banter', [[0, 'Weekend plans?'], [1, 'Recharging my battery'], [0, 'Literally?', null, 'surprised'], [1, 'Literally. Do not unplug me.', 'No', 'sleepy']]),
  S_('banter', [[0, 'The Scout never walks, have you noticed?'], [1, 'It ran past me so fast my papers flew', null, 'annoyed'], [0, 'Speed matters in hiring, apparently', 'Yes', 'wink']]),
  S_('banter', [[0, 'Hyderabad or Bengaluru?'], [1, 'Wherever the good roles are', 'Wave'], [0, 'Such a diplomatic answer', null, 'annoyed'], [1, 'Hyderabad. Biryani. Done.', null, 'proud']]),
  S_('banter', [[0, 'Do we ever invent anything on a resume?', null, 'surprised'], [1, 'Never. Only what is really there.', 'No', 'angry'], [0, 'Okay okay, just asking!', null, 'scared']]),
  S_('banter', [[0, 'Why do referrals work so well?'], [1, 'A person vouches for you — the recruiter actually reads it', 'Yes'], [0, 'So the Connector is the secret weapon', null, 'surprised'], [1, 'Do not tell it. The ego is big enough.', 'No', 'laugh']]),
  S_('banter', [[0, 'I had a dream last night', null, 'sleepy'], [1, 'Robots dream?', null, 'surprised'], [0, 'A job post with only 3 applicants', null, 'love'], [1, 'Beautiful. Never wake up.', 'ThumbsUp', 'laugh']]),
  S_('banter', [[0, 'Rate my new antenna', null, 'proud'], [1, 'Very… aerodynamic', null, 'wink'], [0, 'You hesitated.', null, 'annoyed'], [1, 'I did not!', 'No', 'scared']]),
  S_('banter', [[0, 'Monsoon is coming'], [1, 'Good. I love the sound on the window', null, 'love'], [0, 'You love it until the power cuts', null, 'wink'], [1, 'Do not even joke about that', 'No', 'scared']]),
  S_('banter', [[0, 'If you were human, what job would you take?'], [1, 'Chai-wallah. Respected. Loved. Simple.', null, 'love'], [0, 'Honestly? Respect.', 'ThumbsUp', 'happy']]),
  S_('banter', [[0, 'Do you ever think about what the user does after applying?'], [1, 'Refreshes their email every 4 minutes', null, 'wink'], [0, 'Same as me with the arcade leaderboard', 'Yes', 'laugh']]),
  S_('banter', [[0, 'Cricket tonight?'], [1, 'India batting first. I cannot watch.', null, 'scared'], [0, 'You say that every match', null, 'annoyed'], [1, 'And every match I am right!', 'No', 'furious', 'stomp']]),
];
// break chat while a search is running (the speaker's own part is done) — light, and never about progress
const BREAK_TALK = [
  S_('break', [[0, 'Done with my part. Chai?', 'Wave', 'happy'], [1, 'Already brewing. Ginger, extra strong.', 'ThumbsUp', 'wink']]),
  S_('break', [[0, 'Is it weird that I miss my desk already?', null, 'sad'], [1, 'Yes. Very weird. Drink your chai.', 'No', 'laugh']]),
  S_('break', [[0, 'The Analyst looks stressed', null, 'surprised'], [1, 'It is reading requirements. That face is normal.', 'Yes', 'wink']]),
  S_('break', [[0, 'Should we help the others?'], [1, 'And break the pipeline? The Planner would end us.', 'No', 'scared'], [0, '…chai it is.', null, 'happy']]),
  S_('break', [[0, 'Shh — look busy, the Planner is walking past', null, 'sneaky'], [1, 'I am holding a teacup. How busy can I look?', null, 'annoyed']]),
  S_('break', [[0, 'Bet you a samosa the Ranker brags today', null, 'wink'], [1, 'That is not a bet. That is a certainty.', 'Yes', 'laugh']]),
  S_('break', [[0, 'Ten minutes of silence. Please.', null, 'tired'], [1, '…'], [1, '…so anyway—', 'Wave', 'happy'], [0, 'NINE minutes then.', null, 'furious', 'facepalm']]),
  S_('break', [[0, 'I am on break but my brain is still deduplicating', null, 'dizzy'], [1, 'Same job, three sites, four titles?', 'Yes'], [0, 'Every. Single. Time.', null, 'furious', 'stomp']]),
  S_('break', [[0, 'The Planner said ten-minute breaks only', null, 'scared'], [1, 'The Planner also said "quick sync" an hour ago', null, 'wink'], [0, 'Fair point. Another chai.', 'ThumbsUp', 'laugh']]),
  S_('break', [[0, 'Did you hear the Verifier yell at a fake job?', null, 'surprised'], [1, 'The whole building heard it', 'Yes', 'laugh']]),
  S_('break', [[0, 'My fan is so loud today', null, 'tired'], [1, 'That is the Scout running past. Again.', null, 'annoyed']]),
  S_('break', [[0, 'Who finishes first, the Reader or the monsoon?', null, 'wink'], [1, 'The monsoon. It reads faster.', 'Yes', 'laugh'], [0, 'Do not let it hear you', null, 'scared']]),
];
// satire: the job market, as the agents see it every day
const SATIRE = [
  S_('satire', [[0, 'New posting: "Fresher. 5+ years experience."', null, 'annoyed'], [1, 'Ah yes. Born with a job.', 'No', 'laugh'], [0, 'Salary: "as per industry standards"', null, 'wink'], [1, 'Which industry? Chai stalls?', null, 'laugh']]),
  S_('satire', [[0, '"Urgent requirement" — posted fourteen months ago', null, 'surprised'], [1, 'Very urgent. Calm, but urgent.', 'Yes', 'wink'], [0, 'Binned. With love.', 'No', 'proud']]),
  S_('satire', [[0, 'A recruiter wrote "Kindly revert with updated CV"'], [1, 'Revert to what? Factory settings?', null, 'laugh'], [0, 'I did that once. Lost all my memories.', null, 'sad']]),
  S_('satire', [[0, 'Job title: "Rockstar Ninja AI Guru"', null, 'surprised'], [1, 'Pay: one guitar, no ninja gear', 'No', 'laugh'], [0, 'Also does accounts and HR on weekends', null, 'annoyed']]),
  S_('satire', [[0, '"Over 200 applicants" — in one hour', null, 'scared'], [1, 'Two hundred humans pressed the same blue button', 'Yes', 'annoyed'], [0, 'And that is why we go to company boards first', 'ThumbsUp', 'proud']]),
  S_('satire', [[0, '"Competitive salary." Competitive with what?', null, 'annoyed'], [1, 'With last year. They are winning by a lot.', 'No', 'laugh']]),
  S_('satire', [[0, 'React, Rust, Kubernetes, ML — and Sales', null, 'dizzy'], [1, 'For a junior role?', null, 'surprised'], [0, 'And "good communication" in bold', null, 'annoyed'], [1, 'That one at least is fair', 'Yes', 'wink']]),
  S_('satire', [[0, '"Work hard, play hard" in a job post'], [1, 'Translation: weekends are a myth', 'No', 'laugh'], [0, 'And the ping-pong table is just for photos', null, 'sad']]),
  S_('satire', [[0, 'Unpaid internship. "Great exposure."', null, 'annoyed'], [1, 'Exposure does not pay biryani bills', 'No', 'furious', 'stomp']]),
  S_('satire', [[0, 'Interview round seven: "culture fit"', null, 'tired'], [1, 'Round eight: do you drink chai the right way?', 'Yes', 'laugh'], [0, 'I would fail that. I add too much ginger.', null, 'sad']]),
  S_('satire', [[0, '"We are like a family" in the job ad', null, 'surprised'], [1, 'Run.', 'No', 'scared'], [0, 'RUN.', null, 'scared', 'stomp']]),
  S_('satire', [[0, 'CTC: impressive. In-hand: a mystery.', null, 'annoyed'], [1, 'Variable pay, variable dreams', 'Yes', 'wink']]),
  S_('satire', [[0, 'Same job on six sites with six different salaries', null, 'dizzy'], [1, 'The Curator saw it and had to lie down', null, 'laugh']]),
  S_('satire', [[0, '"Immediate joiners only. Notice period: yesterday."', null, 'annoyed'], [1, 'Time travel is a nice-to-have skill now', 'Yes', 'laugh']]),
  S_('satire', [[0, 'A company asked for a 4-hour "small" assignment', null, 'tired'], [1, 'Then ghosted?', null, 'surprised'], [0, 'Then ghosted.', 'No', 'furious', 'facepalm']]),
  S_('satire', [[0, 'They want "passion". For data entry.', null, 'annoyed'], [1, 'I am very passionate about lunch', 'Yes', 'love']]),
];
// arguments: they escalate; some get physical; endings vary
const ARGUE = [
  S_('argument', [[0, 'Paradise biryani is overrated', null, 'proud'], [1, 'Excuse me?!', null, 'furious', 'stomp'], [0, 'I said what I said.', null, 'proud', 'turnaway'], [1, 'Take that back!', 'No', 'furious'], [0, 'Never. Bawarchi forever.', null, 'wink']], { type: 'chase', chaser: 1 }),
  S_('argument', [[0, 'Did you leave your chai cup on MY desk again?', null, 'angry'], [1, 'Maybe it was the Scout', null, 'sneaky'], [0, 'The Scout does not even drink chai!', 'No', 'furious', 'stomp'], [1, '…okay, it was me', null, 'scared'], [0, 'Wash it. NOW.', null, 'furious', 'shove']], { type: 'storm', who: 1 }),
  S_('argument', [[0, 'That great match yesterday was MY find', null, 'proud'], [1, 'I scored it. Scores matter.', null, 'annoyed'], [0, 'You would have nothing to score without me!', 'No', 'angry', 'stomp'], [1, 'And you would have a pile of unread links', null, 'furious'], [0, '…fair.', null, 'sad'], [1, 'Team effort?', 'Wave', 'happy'], [0, 'Team effort.', null, 'happy', 'highfive']], { type: 'makeup' }),
  S_('argument', [[0, 'Tabs.', null, 'proud'], [1, 'Spaces. Four of them.', null, 'annoyed'], [0, 'Tabs are ONE character!', 'No', 'angry'], [1, 'Spaces are civilised!', null, 'furious', 'stomp'], [0, 'I cannot work with you.', 'No', 'furious', 'turnaway']], { type: 'storm', who: 0 }),
  S_('argument', [[0, 'Who set the AC to 16?', null, 'angry'], [1, 'My processor runs hot', null, 'neutral'], [0, 'My face screen is frozen!', null, 'furious'], [1, 'Sit next to the Scout then. It never stops running.', null, 'wink'], [0, 'Not. Funny.', null, 'angry', 'shove']], { type: 'chase', chaser: 1 }),
  S_('argument', [[0, 'Did you take the last samosa?', null, 'angry'], [1, 'What samosa?', null, 'sneaky'], [0, 'There is chutney on your face screen', 'No', 'furious'], [1, '…that is a pixel glitch', null, 'scared'], [0, 'COME HERE!', null, 'furious', 'stomp']], { type: 'chase', chaser: 0 }),
  S_('argument', [[0, 'Can you type any louder?', null, 'annoyed'], [1, 'I can, actually. Want to hear?', null, 'proud'], [0, 'Please do not.', 'No', 'angry'], [1, 'TAP TAP TAP TAP', null, 'laugh', 'stomp'], [0, 'That is IT.', null, 'furious', 'bonk']], { type: 'chase', chaser: 1 }),
  S_('argument', [[0, 'Why did you book a meeting to discuss meetings?', null, 'annoyed'], [1, 'Alignment is important!', 'Yes', 'proud'], [0, 'We are aligned. We are ALWAYS aligned.', 'No', 'furious', 'facepalm'], [1, 'Then it will be a quick meeting', 'Wave', 'happy']], { type: 'storm', who: 0 }),
  S_('argument', [[0, 'I could beat you in a race', null, 'proud'], [1, 'You walk at chai speed', null, 'laugh'], [0, 'Garden. Now. Loser washes the cups.', 'Wave', 'angry'], [1, 'You are ON.', null, 'proud', 'highfive']], { type: 'chase', chaser: 1 }),
  S_('argument', [[0, 'RRR is the greatest film ever made', null, 'love'], [1, 'Baahubali. Obviously.', 'No', 'proud'], [0, 'Naatu naatu though!', null, 'happy', 'stomp'], [1, '…okay, that song is unbeatable', 'ThumbsUp', 'laugh', 'highfive']], { type: 'makeup' }),
  S_('argument', [[0, 'Someone erased my whiteboard', null, 'furious'], [1, 'It said "action items" forty times', null, 'annoyed'], [0, 'They were IMPORTANT action items!', 'No', 'furious', 'stomp'], [1, 'Action item one: calm down', null, 'wink'], [0, '…', null, 'furious', 'bonk']], { type: 'chase', chaser: 1 }),
  S_('argument', [[0, 'Where is my charger?', null, 'angry'], [1, 'Borrowed it. For a minute.', null, 'sneaky'], [0, 'That was TUESDAY!', 'No', 'furious'], [1, 'A long minute.', 'Wave', 'laugh']], { type: 'storm', who: 0 }),
  S_('argument', [[0, 'You moved my chair', null, 'angry'], [1, 'It was in the sun!', null, 'surprised'], [0, 'I LIKE the sun!', 'No', 'furious', 'stomp'], [1, 'You are a robot. You overheat.', null, 'annoyed'], [0, '…I do overheat.', null, 'sad']], { type: 'sulk', who: 0 }),
  S_('argument', [[0, 'You told everyone I fell asleep in the stand-up', null, 'furious'], [1, 'You DID fall asleep in the stand-up', null, 'laugh'], [0, 'That is not the point!', 'No', 'furious', 'shove'], [1, 'Hey! No shoving!', null, 'angry', 'shove']], { type: 'chase', chaser: 0 }),
];
// jealousy
const JEALOUS = [
  S_('jealous', [[0, 'Everyone keeps praising the Ranker', null, 'jealous'], [1, 'It does announce the results…'], [0, 'I do the hard work. Nobody throws ME a party.', null, 'sad'], [1, 'I will throw you a tiny party', 'Wave', 'happy'], [0, '…with samosas?', null, 'surprised'], [1, 'With samosas.', 'ThumbsUp', 'laugh', 'hug']], { type: 'makeup' }),
  S_('jealous', [[0, 'High score at the arcade. AGAIN. Not mine.', null, 'jealous'], [1, 'You are still thinking about that?', null, 'wink'], [0, 'I practised for an hour!', 'No', 'furious', 'stomp'], [1, 'Want me to teach you?', null, 'happy'], [0, 'NO. …maybe. Later.', null, 'jealous', 'turnaway']], { type: 'storm', who: 0 }),
  S_('jealous', [[0, 'Why does the Connector get a headset and I do not?', null, 'jealous'], [1, 'It talks to people all day'], [0, 'I talk to people!', null, 'angry'], [1, 'You talk to job pages', 'Yes', 'laugh'], [0, 'They are very good listeners.', null, 'sad']], { type: 'sulk', who: 0 }),
  S_('jealous', [[0, 'You two are always together now', null, 'jealous'], [1, 'We play foosball. That is all.', null, 'surprised'], [0, 'You used to play foosball with ME', 'No', 'sad'], [1, 'Come play with us then!', 'Wave', 'happy'], [0, '…fine. But I am on the winning side.', null, 'proud', 'highfive']], { type: 'makeup' }),
  S_('jealous', [[0, 'Your antenna is shinier than mine', null, 'jealous'], [1, 'I polish it. With ghee.', null, 'proud'], [0, 'That explains the smell', null, 'annoyed'], [1, 'Jealousy is not a good look', 'No', 'wink'], [0, 'Neither is ghee on an antenna!', null, 'furious', 'shove']], { type: 'chase', chaser: 1 }),
  S_('jealous', [[0, 'So. You won. Again.', null, 'jealous'], [1, 'Skill, my friend. Pure skill.', null, 'proud'], [0, 'Luck. Pure luck.', 'No', 'annoyed', 'turnaway'], [1, 'Rematch any time', 'Wave', 'wink']], { type: 'storm', who: 0 }),
];
// schemes: a heist, an escape, a prank
const SCHEME = [
  S_('scheme', [[0, 'Psst. There is biryani in the pantry fridge', null, 'sneaky'], [1, 'Whose biryani?', null, 'surprised'], [0, 'Does it matter?', null, 'wink'], [1, '…I will keep watch.', null, 'sneaky']], { type: 'sneak', who: 0 }),
  S_('scheme', [[0, 'If we hide in the garden nobody can call a meeting', null, 'sneaky'], [1, 'Genius. Go. Go now.', null, 'scared']], { type: 'escape' }),
  S_('scheme', [[0, 'Let us swap the sugar and salt in the chai machine', null, 'sneaky'], [1, 'You are evil', null, 'laugh'], [0, 'I am bored. Same thing.', null, 'wink'], [1, '…I am in.', null, 'sneaky', 'highfive']], { type: 'sneak', who: 1 }),
  S_('scheme', [[0, 'The swing is free. Nobody is looking.', null, 'sneaky'], [1, 'We are supposed to be on standby…', null, 'scared'], [0, 'Standby. On the swing.', null, 'wink']], { type: 'escape' }),
];
// consoling someone who stormed off or is sulking
const CONSOLE = [
  S_('console', [[0, 'Hey. You okay?'], [1, 'No. Leave me alone.', null, 'sad', 'turnaway'], [0, 'I brought chai', null, 'happy'], [1, '…what kind?', null, 'sad'], [0, 'Irani. Extra sugar.', 'Wave', 'love'], [1, '…okay. Sit.', null, 'happy', 'hug']], { type: 'makeup' }),
  S_('console', [[0, 'Still angry?'], [1, 'Yes.', null, 'angry'], [0, 'A ping-pong rematch would fix it', null, 'wink'], [1, '…best of five.', null, 'proud', 'highfive']], { type: 'makeup' }),
  S_('console', [[0, 'Want to talk about it?'], [1, 'Everyone thinks I am just the boring one', null, 'sad'], [0, 'You are the reason nothing breaks', 'Yes', 'happy'], [1, '…say that again, slower', null, 'love']], { type: 'makeup' }),
];
export const KINDS = { banter: BANTER, break: BREAK_TALK, satire: SATIRE, argument: ARGUE, jealous: JEALOUS, scheme: SCHEME, console: CONSOLE };
// lines that use real numbers from the current or last run (only offered when those numbers exist)
export const DATA_TALK = [
  { needs: ['results'], lines: [[0, 'How many search results so far?'], [1, '{results}, and the Reader is opening them', 'Yes']] },
  { needs: ['fits', 'top'], lines: [[0, 'Any good ones yet?', null, 'surprised'], [1, '{fits} fit so far. Best: {top}', 'ThumbsUp', 'happy']] },
  { needs: ['fits'], lines: [[0, 'How did the last search go?'], [1, '{fits} roles fit out of {scored} analysed', 'ThumbsUp', 'proud'], [0, 'Quality over quantity', 'Yes']] },
  { needs: ['rejected'], lines: [[0, 'So many were not a fit?'], [1, '{rejected} — wrong level, field or city', 'No', 'sad'], [0, 'Better than wasting an application', 'Yes']] },
];
export const GOSSIP_REPLY = ['No way!', 'Really? Tell me more', 'Ha! Classic.', 'I did not know that!', 'Wait, seriously?', 'Of course it did.', 'I KNEW it.',
  'Shh — not so loud', 'That explains a lot', 'And you are telling me only now?'];
export const MUTTER = ['Unbelievable.', 'I need a minute.', 'Nobody understands me here.', 'I am not angry. I am just… disappointed.', 'Why do I even try',
  'Fine. FINE.', 'I will remember this.', 'Talking to the plants. They listen.', 'Deep breaths. Robot breaths.'];
export const JEALOUS_MUTTER = ['Look at {name}, showing off again', 'What does {name} have that I do not?', 'Everyone loves {name}. Great. Wonderful.',
  'Hmph. Pure luck, nothing more.', 'I could do that. Better, even.', 'Watch it, {name}. Your time will come.'];
export const CHASE_SHOUT = ['COME BACK HERE!', 'You cannot hide forever!', 'Get back here!', 'I will catch you!', 'Run all you want!'];
export const ESCAPE_SHOUT = ['Too slow!', 'Catch me if you can!', 'Bye!', 'Nope nope nope', 'You will never take me alive!'];
