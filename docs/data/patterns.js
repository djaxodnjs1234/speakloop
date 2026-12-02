/* =========================================================
   한국어 화자에게 흔한 영어 발음 패턴 (화면용 설명·연습 데이터)
   id 는 pipeline/patterns.py 와 같아야 함.
   pairs: 최소대립쌍 [정답 소리 단어, 한국식으로 내면 들리는 단어]
   words: 단어 연습용
   ========================================================= */
window.PATTERNS = [
  {
    id: 'R_L', name: 'R과 L', sym: 'ɹ · l', impact: 'high',
    problem: '한국어 ㄹ 하나로 r과 l을 모두 내서 right와 light, rice와 lice가 같게 들려요.',
    how: [
      'R: 혀끝을 어디에도 대지 않고 뒤로 살짝 말아 올려요. 입술은 "우"처럼 살짝 내밀고 시작하면 쉬워요 → "(우)r-ight".',
      'L: 혀끝을 윗니 뒤 잇몸에 확실히 붙였다가 떼요. 붙이는 순간이 들려야 해요.',
      '단어 끝 L (feel, call, school): 혀끝을 잇몸에 붙인 채로 끝내요. 뒤에 "르/어"를 붙이지 않아요.'
    ],
    pairs: [['right', 'light'], ['read', 'lead'], ['rock', 'lock'], ['fry', 'fly'], ['grass', 'glass'], ['pray', 'play'], ['wrong', 'long'], ['correct', 'collect'], ['arrive', 'alive'], ['road', 'load']],
    words: ['really', 'library', 'travel', 'world', 'problem', 'girlfriend', 'early', 'already', 'rule', 'real']
  },
  {
    id: 'ER', name: 'R 받침 모음 (er · ar · or)', sym: 'ɚ · ɝ · ɑɹ', impact: 'high',
    problem: 'car를 "카", work를 "웍", here를 "히어"처럼 r 없이 끝내요. 캐나다·미국 영어에서는 r을 분명히 내야 자연스러워요.',
    how: [
      '모음을 내면서 혀를 뒤로 말아 올린 상태를 끝까지 유지해요. "어" 다음에 r을 붙이는 게 아니라 모음 자체에 r 색깔을 입혀요.',
      'bird, work, girl, first의 ɝ: 처음부터 혀를 만 채로 "ㄹ얼—". 입을 크게 벌리지 않아요.',
      'car, park(ɑɹ) · more, door(ɔɹ): "아/오"를 낸 뒤 혀를 말아 올리며 끝내요.'
    ],
    pairs: [['heart', 'hot'], ['cart', 'cot'], ['bird', 'bud'], ['hurt', 'hut'], ['shirt', 'shut'], ['firm', 'fum']],
    words: ['work', 'world', 'first', 'girl', 'learn', 'early', 'heart', 'car', 'morning', 'teacher']
  },
  {
    id: 'F_P', name: 'F와 P', sym: 'f · p', impact: 'high',
    problem: 'f를 ㅍ으로 내서 coffee가 "커피", fine이 pine처럼 들려요.',
    how: [
      '윗니를 아랫입술 안쪽에 살짝 대고, 그 틈으로 바람을 "ffff—" 길게 내보내요.',
      '입술끼리 붙으면 p가 돼요. 거울을 보며 윗니가 보이는지 확인하세요.'
    ],
    pairs: [['fan', 'pan'], ['fork', 'pork'], ['fine', 'pine'], ['fast', 'past'], ['full', 'pull'], ['leaf', 'leap'], ['wife', 'wipe'], ['coffee', 'copy']],
    words: ['coffee', 'family', 'friend', 'Friday', 'feel', 'food', 'favorite', 'phone', 'often', 'before']
  },
  {
    id: 'V_B', name: 'V와 B', sym: 'v · b', impact: 'high',
    problem: 'v를 ㅂ으로 내서 very가 berry, vote가 boat처럼 들려요.',
    how: [
      'f와 같은 입 모양(윗니 + 아랫입술)에서 목을 울리며 "vvvv—" 진동을 내요. 입술이 간질간질해야 해요.',
      '입술끼리 붙이면 b가 돼요.'
    ],
    pairs: [['van', 'ban'], ['very', 'berry'], ['vote', 'boat'], ['vest', 'best'], ['curve', 'curb'], ['vow', 'bow']],
    words: ['very', 'video', 'visit', 'have', 'live', 'travel', 'never', 'every', 'Vancouver', 'Victoria']
  },
  {
    id: 'TH', name: 'TH (무성 θ)', sym: 'θ', impact: 'mid',
    problem: 'think가 sink, three가 "쓰리/트리"처럼 들려요.',
    how: [
      '혀끝을 윗니와 아랫니 사이로 살짝 내밀고 그 사이로 바람을 내보내요. 혀를 깨물지 말고 대기만 해요.',
      '처음엔 과장해서 혀를 확실히 내밀고 연습하세요.'
    ],
    pairs: [['think', 'sink'], ['thank', 'tank'], ['three', 'tree'], ['thin', 'sin'], ['mouth', 'mouse'], ['path', 'pass'], ['faith', 'face'], ['thought', 'taught']],
    words: ['think', 'thank', 'three', 'thing', 'birthday', 'month', 'nothing', 'something', 'both', 'Thursday']
  },
  {
    id: 'DH', name: 'TH (유성 ð) — the, this, that', sym: 'ð', impact: 'mid',
    problem: 'the, this, that, they를 "더·디스·댓·데이"(d)로 내요. 가장 자주 쓰는 단어들이라 눈에 잘 띄어요.',
    how: [
      'θ와 같은 혀 위치(이 사이)에서 목을 울려요. 혀가 이 사이에서 떨리는 느낌이 나야 해요.',
      '빠르게 말할 때도 혀끝이 윗니 뒤에 "닿는" 정도는 유지해요. 잇몸을 치면 d가 돼요.'
    ],
    pairs: [['then', 'den'], ['they', 'day'], ['though', 'dough'], ['there', 'dare'], ['those', 'doze'], ['breathe', 'breed']],
    words: ['the', 'this', 'that', 'they', 'there', 'with', 'mother', 'brother', 'weather', 'together']
  },
  {
    id: 'Z_J', name: 'Z', sym: 'z', impact: 'mid',
    problem: 'zero를 "제로(jero)", zoo를 "주"처럼 한국어 ㅈ으로 내요.',
    how: [
      's처럼 혀끝을 잇몸 가까이 두되 붙이지 말고, 틈으로 "zzzz—" 소리를 길게 내며 목을 울려요 (벌 소리).',
      '혀가 잇몸에 붙었다 떨어지면 ㅈ(dʒ)이 돼요.'
    ],
    pairs: [['zest', 'jest']],
    words: ['zero', 'zoo', 'zone', 'easy', 'busy', 'music', 'lazy', 'because', 'reason', 'Brazil']
  },
  {
    id: 'SI_SHI', name: 'S + 이 (see / she)', sym: 'si · ʃi', impact: 'mid',
    problem: 'see, sit의 s를 "쉬"로 내서 she처럼 들려요.',
    how: [
      '입꼬리를 옆으로 당기고, 혀끝을 윗니 뒤 가까이 둔 채 "스-이"라고 내요.',
      '입술을 앞으로 내밀면 sh가 돼요. 입술은 납작하게 유지하세요.'
    ],
    pairs: [['see', 'she'], ['seat', 'sheet'], ['sip', 'ship'], ['sin', 'shin']],
    words: ['see', 'city', 'sit', 'single', 'simple', 'sister', 'seat', 'sea', 'listen', 'decision']
  },
  {
    id: 'I_IH', name: '긴 이(iː)와 짧은 이(ɪ)', sym: 'iː · ɪ', impact: 'mid',
    problem: 'ship과 sheep, live와 leave를 같게 내요. 보통 짧은 ɪ를 긴 "이"로 내요.',
    how: [
      'ɪ (ship, live, it): 힘을 빼고 짧게. "이"와 "에" 중간쯤으로 입을 살짝 더 벌려요.',
      'iː (sheep, leave, eat): 입꼬리를 옆으로 당기고 길게 "이—".'
    ],
    pairs: [['ship', 'sheep'], ['sit', 'seat'], ['live', 'leave'], ['fill', 'feel'], ['bit', 'beat'], ['hit', 'heat'], ['chip', 'cheap'], ['slip', 'sleep']],
    words: ['live', 'big', 'think', 'city', 'little', 'interesting', 'visit', 'listen', 'busy', 'English']
  },
  {
    id: 'AE_E', name: 'æ와 ɛ (bad / bed)', sym: 'æ · ɛ', impact: 'mid',
    problem: 'bad와 bed, man과 men을 같게 "에"로 내요.',
    how: [
      'æ: 턱을 아래로 크게 내리고 입꼬리를 옆으로 당겨 "애—"를 길게. 손가락 두 개가 들어갈 만큼 벌려요.',
      'ɛ: 입을 덜 벌린 짧은 "에".'
    ],
    pairs: [['bad', 'bed'], ['man', 'men'], ['sad', 'said'], ['pan', 'pen'], ['bat', 'bet'], ['had', 'head'], ['sat', 'set'], ['dad', 'dead']],
    words: ['Canada', 'family', 'happy', 'class', 'actually', 'thank', 'have', 'stand', 'travel', 'back']
  },
  {
    id: 'O_OU', name: 'ɑ/ɔ와 oʊ (caught / coat)', sym: 'ɑ · ɔ · oʊ', impact: 'low',
    problem: 'coffee, call, walk의 모음을 "오"로 내서 coat처럼 들려요. 북미 영어에서는 "아"에 가까워요.',
    how: [
      'coffee, call, walk, talk, hot: 입을 크게 벌린 "아"에 가깝게. coffee ≈ "카-fee".',
      'go, coat, home의 oʊ: "오"로 시작해서 입술을 모으며 "우"로 끝내요 → "오우".'
    ],
    pairs: [['caught', 'coat'], ['law', 'low'], ['bought', 'boat'], ['called', 'cold'], ['walk', 'woke'], ['saw', 'so'], ['ball', 'bowl'], ['hall', 'hole']],
    words: ['coffee', 'call', 'walk', 'talk', 'all', 'small', 'water', 'office', 'long', 'often']
  },
  {
    id: 'U_UH', name: '짧은 우(ʊ)와 긴 우(uː)', sym: 'ʊ · uː', impact: 'low',
    problem: 'full과 fool, pull과 pool, look과 Luke를 같게 내요.',
    how: [
      'ʊ (full, look, good, book): 힘을 빼고 짧게. "으"와 "우" 사이, 입술을 살짝만 둥글게.',
      'uː (fool, food, school): 입술을 모아 길게 "우—".'
    ],
    pairs: [['full', 'fool'], ['pull', 'pool'], ['look', 'Luke']],
    words: ['good', 'book', 'look', 'could', 'would', 'should', 'cook', 'foot', 'put', 'woman']
  },
  {
    id: 'W_DROP', name: 'W + 우 (woman, would)', sym: 'w', impact: 'low',
    problem: 'woman을 "우먼", would를 "우드"처럼 w 없이 내요.',
    how: [
      '입술을 먼저 작게 오므렸다가(“우”) 빠르게 풀면서 모음으로 넘어가요. w는 미끄러지는 소리예요 → "(우)워먼".'
    ],
    pairs: [],
    words: ['woman', 'would', 'wood', 'wool', 'wolf', 'women', 'wound', 'woke', 'work', 'week']
  },
  {
    id: 'EPEN', name: "끝자음 뒤 '으' 붙이기", sym: '-ɯ', impact: 'mid',
    problem: 'bus를 "버스", milk를 "밀크", desk를 "데스크"처럼 끝자음 뒤에 "으"를 붙여 음절이 늘어나요.',
    how: [
      '끝자음에서 소리를 딱 멈추고 모음을 붙이지 않아요.',
      'k, t, p는 입 모양만 만들고 세게 터뜨리지 않아도 돼요. s, z, f, v는 바람 소리로만 끝내요.'
    ],
    pairs: [],
    words: ['bus', 'milk', 'desk', 'stop', 'bag', 'church', 'judge', 'test', 'cake', 'clubs']
  }
];
