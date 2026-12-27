/* Every line of the English page. The two languages must have the same shape: test/content.test.js checks it.
   Anything under `real` or `code` is copied from src/piko, and the same test looks it up there. */
export default {
  lang: 'en',
  other: { lang: 'it', label: 'Italiano', href: 'it/' },
  meta: {
    title: 'Piko, the Windows agent that asks before it touches',
    description:
      'Piko uses Windows programs for you. Before it types or presses anything it shows you what it wants to do and waits for you to approve. It runs on your computer. Alpha for Windows 10 and 11.',
  },
  ui: {
    skip: 'Skip to content',
    code: 'Code on GitHub',
    stop: 'Stop everything',
    go: 'Start again',
    loading: 'Opening the room…',
    still: 'Your browser cannot show the 3D scene. The page works all the same.',
    scene: 'A desk at night. Piko, a small honey-coloured jelly robot with a red button on its head, stands under a lamp.',
  },
  hero: {
    title: 'It only sees where you shine the light.',
    lead: 'Piko uses Windows programs for you: it types some text, it presses a button. First, though, it shows you what it wants to do, and if you don’t approve it touches nothing.',
    get: 'Download for Windows',
    watch: 'Watch it work',
    lampHint: 'The lamp follows you.',
    lampOn: 'Turn it on',
    lampOff: 'Turn it off',
    note: 'It’s an alpha, so try it on things you can redo.',
  },
  how: {
    title: 'How it works',
    lead: 'Type something and watch the laptop. It’s a simulation, so your own computer isn’t involved.',
    field: 'What should it write in Notepad?',
    sample: 'Buy some milk',
    ask: 'Ask Piko',
    again: 'Start over',
    steps: [
      'It looks at the window you picked and at no other.',
      'It writes a list of actions, twenty-four at most.',
      'It shows you the list and waits.',
      'If you approve, it runs them one at a time.',
      'Then it reads the window again, and if the result isn’t there it stops and tells you.',
    ],
    request: {
      title: 'May I?',
      text: 'I’d like to write “{text}” in Notepad, in the window reminder.txt. Then I’ll read it back to check that it’s there.',
      yes: 'Approve',
      no: 'Reject',
    },
    status: {
      observing: 'Piko is looking at Notepad.',
      planning: 'Piko is writing the list.',
      waiting: 'Piko is waiting for your answer.',
      executing: 'You approved. Piko is typing.',
      verifying: 'Piko is reading Notepad again.',
      completed: 'Done. Notepad now says “{text}”.',
      cancelled: 'You said no, so nothing changed in Notepad.',
    },
  },
  limits: {
    title: 'How it doesn’t work',
    lead: 'In some cases Piko stops and says why. Pick one to read the answer: the words in italics are the program’s real message.',
    try: '{light}, {window}, {ghost}, {already}, {password} or {key}.',
    troubles: {
      light: {
        name: 'Take its light away',
        real: 'No permission grant for',
        shown: 'No permission grant for notepad.exe',
        plain: 'You haven’t given me permission for Notepad, so I don’t even look at it.',
      },
      window: {
        name: 'switch windows while it types',
        real: 'Foreground window or process changed; refusing input',
        plain: 'There’s another window in front now. The text would land in the wrong place, so I stop.',
      },
      ghost: {
        name: 'make it press a button that isn’t there',
        real: 'I see no way to do this with what this window shows now.',
        plain:
          'The model can only choose among the buttons that are really in the window. If yours isn’t there, there’s no list to approve.',
      },
      already: {
        name: 'ask for something already done',
        real: 'The window already shows what you asked for, so there is nothing to do.',
        plain: 'It was like that when I got here, so I leave it alone and don’t take the credit.',
      },
      password: {
        name: 'put a password in front of it',
        real: 'Sensitive password field detected; observation blocked',
        plain: 'This window has a password field, and I don’t read those.',
      },
      key: {
        name: 'hold a key down while it types',
        real: 'Cannot override a key held by the user',
        plain: 'You’re holding a key down. If I type now it all gets mixed up, so I don’t.',
      },
    },
    honestTitle: 'The real limits',
    honest: [
      'It’s an alpha: don’t use it for money, sensitive data or anything you can’t undo. It works in a single window and doesn’t move between programs. It sees what programs tell Windows about themselves, so a button with no name doesn’t exist for Piko.',
      'Small models get things wrong more often. A plan that makes no sense is thrown away, but a wrong one can also look right, so read it before you approve. The red button blocks the next action, and one that has already started may finish. The installer isn’t signed and hasn’t been certified yet on clean copies of Windows 10 and 11.',
    ],
  },
  what: {
    title: 'What it does',
    modes: {
      work: {
        name: 'It works in one window',
        text: 'It types text, presses buttons and uses shortcuts in the program you picked. If the job is long it splits it into pieces, and asks you again before each one.',
      },
      teach: {
        name: 'It learns by watching you',
        text: 'You do the job once, in five minutes at most. Piko records the clicks and pictures of that window, never the letters you type, and turns them into a draft you can correct.',
      },
      skills: {
        name: 'It reuses what it learned',
        text: 'Corrected drafts become skills. You can run them again with different words, export them, and go back to the previous version if you don’t like a change.',
      },
      coach: {
        name: 'It gives advice while you play',
        text: 'It watches the game and suggests what to do, in words only. The gamepad stays in your hands and the pictures aren’t kept.',
      },
    },
  },
  says: {
    title: 'What it says',
    lead: 'These sentences are in the program, written exactly like this. Next to each one is what it means.',
    play: 'Pick one and Piko says it.',
    lines: [
      {
        code: 'Windows did not allow focusing the reviewed application.',
        plain: 'Windows wouldn’t let me switch to that window, so I wrote nothing.',
      },
      {
        code: 'Selected window PID was reused; operation refused',
        plain: 'The window looks the same, but there’s another program inside it. I stop.',
      },
      {
        code: 'Application restarted; execution not automatically resumed',
        plain: 'I was restarted. I’ll carry on when you tell me to.',
      },
      { code: 'Successful session is not proof of generalization', plain: 'It worked once, which doesn’t mean it always will.' },
      { code: 'Credential managers may not be recorded', plain: 'I don’t record the programs that hold your passwords.' },
      { code: 'Cloud models are not supported; Piko inference stays local', plain: 'I only use models that run on your computer.' },
      {
        code: 'Approve only a reviewed pending plan',
        plain: 'You can only approve a plan that’s in front of you and waiting for an answer.',
      },
    ],
  },
  home: {
    title: 'Where your data stays',
    text: [
      'On your computer. The model runs locally with Ollama, and if you pick one in the cloud Piko refuses it. There’s no account and there are no hidden statistics. It can’t be reached from the network, because it only answers the computer it runs on.',
      'It takes a picture of the screen only when you ask, one at a time. Permissions last one session: when you close Piko it forgets them.',
      'What it did, your demonstrations and your Skills are in the folder %LOCALAPPDATA%\\Piko. They stay there even if you uninstall it: to remove them, delete the folder.',
    ],
  },
  get: {
    title: 'Download it',
    lead: 'You need 64-bit Windows 10 or 11, and Ollama with a model installed. The installer isn’t signed, so Windows will warn you before opening it.',
    prepare: 'Prepare the download',
    preparing: 'Reading the latest version from GitHub…',
    direct: 'All versions on GitHub',
    request: {
      title: 'May I download it?',
      file: 'File',
      size: 'Size',
      date: 'Published',
      sum: 'SHA-256',
      sign: 'Signature',
      signValue: 'None, for now',
      yes: 'Approve and download',
      no: 'Reject',
    },
    done: 'The download has started. Compare the SHA-256 before you open the file.',
    refused: 'You said no, so nothing was downloaded.',
    failed: 'I can’t read the latest version from here. You’ll find it on GitHub.',
    source: 'If you’d rather start from the code, the instructions are in the README.',
  },
  foot: {
    text: 'The red button on its head works: here it stops the scene, in the app it stops Piko.',
    credits: 'The objects on the desk come from Poly Haven, in the public domain (CC0). Thanks to {authors}.',
    type: 'The typeface is Besley, by Owen Earl.',
    legal: 'Piko is a personal project in alpha. The code is public on GitHub.',
  },
  bubble: {
    wake: 'Oh, hello.',
    sleep: 'Good night.',
    poke: ['Hey!', 'I’m jelly, not a stress ball.', 'Stop it, I’m all wobbly.'],
    stop: 'Stopped.',
    go: 'I’m back.',
    ask: 'May I?',
    done: 'Done.',
    no: 'I touched nothing.',
    spoon: 'I don’t like that spoon.',
    file: 'Shall I get it?',
  },
  screen: {
    title: 'reminder.txt, Notepad',
    menu: ['File', 'Edit', 'Format'],
    tagMenu: 'Menu bar',
    tagEdit: 'Text editor',
    tagClose: 'Close',
    password: 'Password',
    ghost: 'Save all',
  },
  tv: { tip: 'Jump a beat earlier' },
};
