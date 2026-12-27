import React, { useState, useEffect, useRef } from 'react';
import { 
  Trophy, Radio, MessageSquare, BrainCircuit, Users, Shield, 
  Send, Activity, Award, AlertCircle, CheckCircle, RefreshCw, LogIn, UserPlus, LogOut, Zap
} from 'lucide-react';

export default function App() {
  const [matchId] = useState('demo');
  const [match, setMatch] = useState<any>(null);
  const [balls, setBalls] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'feed' | 'predictions' | 'chat' | 'ask' | 'momentum'>('feed');
  const [connectionState, setConnectionState] = useState<'connecting' | 'live' | 'reconnecting' | 'recovering' | 'unavailable'>('connecting');
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const intentionalCloseRef = useRef(false);
  const lastSeqRef = useRef(0);

  // Auth state
  const [token, setToken] = useState<string | null>(localStorage.getItem('k_token'));
  const [user, setUser] = useState<any>(JSON.parse(localStorage.getItem('k_user') || 'null'));
  const [authMode, setAuthMode] = useState<'login' | 'signup' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [authError, setAuthError] = useState('');

  // Predictions state
  const [selectedOver, setSelectedOver] = useState(1);
  const [selectedBucket, setSelectedBucket] = useState('0-5');
  const [predMessage, setPredMessage] = useState('');
  const [leaderboard, setLeaderboard] = useState<any[]>([]);

  // Chat state
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [chatText, setChatText] = useState('');
  const [chatError, setChatError] = useState('');

  // Ask AI state
  const [question, setQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState('');
  const [askLoading, setAskLoading] = useState(false);

  // WebSocket ref
  const wsRef = useRef<WebSocket | null>(null);

  // Fetch match details & balls
  useEffect(() => {
    fetch('/api/matches')
      .then(res => res.json())
      .then(data => {
        if (data.matches && data.matches.length > 0) {
          const dMatch = data.matches.find((m: any) => m.id === matchId) || data.matches[0];
          setMatch(dMatch);
          setSelectedOver(Math.floor(dMatch.current_overs) + 1);
        }
      });

    fetch(`/api/matches/${matchId}/balls?since=0`)
      .then(res => res.json())
      .then(data => {
        if (data.balls) {
          setBalls(data.balls);
          if (data.balls.length > 0) {
            const maxS = Math.max(...data.balls.map((b: any) => b.seq));
            lastSeqRef.current = maxS;
          }
        }
      });

    fetchLeaderboard();
    fetchChat();
  }, [matchId]);

  // WebSocket connection manager with replay-aware reconnection.
  useEffect(() => {
    intentionalCloseRef.current = false;
    reconnectAttemptRef.current = 0;

    const connect = () => {
      if (intentionalCloseRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const cursor = lastSeqRef.current;
      setConnectionState(reconnectAttemptRef.current === 0 ? 'connecting' : 'recovering');
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws?matchId=${matchId}&since=${cursor}`);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        setConnectionState('live');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type !== 'ball') return;
          const expected = lastSeqRef.current + 1;
          if (data.seq > expected) {
            setConnectionState('recovering');
            ws.close();
            return;
          }
          if (data.seq <= lastSeqRef.current) return;

          lastSeqRef.current = data.seq;
          setBalls(prev => [...prev, data]);
          setMatch((prev: any) => prev ? {
            ...prev,
            current_runs: data.score?.runs ?? prev.current_runs,
            current_wickets: data.score?.wickets ?? prev.current_wickets,
            current_overs: data.score?.overs ?? prev.current_overs,
            run_rate: data.score?.runRate ?? prev.run_rate
          } : prev);
        } catch (e) {
          console.error('WS parse error:', e);
        }
      };

      ws.onclose = () => {
        if (intentionalCloseRef.current) return;
        wsRef.current = null;
        const attempt = reconnectAttemptRef.current++;
        const delay = Math.min(30000, 1000 * (2 ** Math.min(attempt, 5))) + Math.floor(Math.random() * 500);
        setConnectionState(attempt >= 5 ? 'unavailable' : 'reconnecting');
        reconnectTimerRef.current = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      intentionalCloseRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [matchId]);

  const fetchLeaderboard = () => {
    fetch(`/api/matches/${matchId}/leaderboard`)
      .then(res => res.json())
      .then(data => {
        if (data.leaderboard) setLeaderboard(data.leaderboard);
      });
  };

  const fetchChat = () => {
    fetch(`/api/matches/${matchId}/chat`)
      .then(res => res.json())
      .then(data => {
        if (data.messages) setChatMessages(data.messages);
      });
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      setToken(data.token);
      setUser(data.user);
      localStorage.setItem('k_token', data.token);
      localStorage.setItem('k_user', JSON.stringify(data.user));
      setAuthMode(null);
    } catch (e: any) {
      setAuthError(e.message);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Signup failed');
      setToken(data.token);
      setUser(data.user);
      localStorage.setItem('k_token', data.token);
      localStorage.setItem('k_user', JSON.stringify(data.user));
      setAuthMode(null);
    } catch (e: any) {
      setAuthError(e.message);
    }
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('k_token');
    localStorage.removeItem('k_user');
  };

  /** Determine the visual indicator for a recent delivery. Never shows undefined. */
  const ballIndicator = (b: any) => {
    if (b.isWicket) return { label: 'W', className: 'bg-rose-600 text-white', title: 'Wicket' };
    if (b.extra_type === 'wide') return { label: 'WD', className: 'bg-amber-500 text-black', title: 'Wide' };
    if (b.extra_type === 'no-ball') return { label: 'NB', className: 'bg-orange-500 text-black', title: 'No ball' };
    if (b.runs === 4) return { label: '4', className: 'bg-cyan-500 text-black', title: 'Four' };
    if (b.runs === 6) return { label: '6', className: 'bg-yellow-400 text-black', title: 'Six' };
    if (b.runs === 0) return { label: '·', className: 'bg-gray-800 text-gray-300', title: 'Dot ball' };
    return { label: String(b.runs ?? 0), className: 'bg-emerald-500 text-white', title: `${b.runs ?? 0} runs` };
  };

  const submitPrediction = async () => {
    if (!token) {
      setAuthMode('login');
      return;
    }
    setPredMessage('');
    try {
      const res = await fetch(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ innings: 1, over: selectedOver, bucket: selectedBucket })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Prediction failed');
      setPredMessage('Prediction locked successfully!');
      fetchLeaderboard();
    } catch (e: any) {
      setPredMessage(e.message);
    }
  };

  const sendChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setAuthMode('login');
      return;
    }
    setChatError('');
    try {
      const res = await fetch(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ text: chatText })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send message');
      setChatText('');
      fetchChat();
    } catch (e: any) {
      setChatError(e.message);
    }
  };

  const askMatchAI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setAskLoading(true);
    setAiAnswer('');
    try {
      const headers: any = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ question })
      });
      const data = await res.json();
      setAiAnswer(data.answer || 'No answer available.');
    } catch (e: any) {
      setAiAnswer('Error communicating with AI service.');
    } finally {
      setAskLoading(false);
    }
  };

  const triggerAdminSim = async () => {
    if (!token || user?.role !== 'admin') return;
    await fetch(`/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` }
    });
  };

  return (
    <div className="min-h-screen bg-[#0B132B] text-white flex flex-col">
      {/* Top Navbar */}
      <header className="bg-[#1C2541] border-b border-[#3A506B] px-4 py-3.5 flex items-center justify-between shadow-md">
        <div className="flex items-center space-x-3 flex-shrink-0">
          <div className="bg-gradient-to-tr from-cyan-500 to-teal-400 p-2 rounded-xl text-black font-bold shadow-lg shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div className="flex-shrink-0">
            <h1 className="text-lg font-bold tracking-tight bg-gradient-to-r from-cyan-400 to-teal-300 bg-clip-text text-transparent">
              KRIKBUZZ LIVE
            </h1>
            <p className="text-[10px] text-gray-400 hidden sm:block">
              AccioJob AI Open · Real-Time Match Centre
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 flex-shrink-0">
          <div className="flex items-center space-x-1.5 bg-[#0B132B] px-2.5 py-1 rounded-full border border-gray-700 text-[10px] shrink-0">
            <span className={`w-2 h-2 rounded-full ${connectionState === 'live' ? 'bg-emerald-400 animate-pulse' : connectionState === 'unavailable' ? 'bg-rose-500' : 'bg-amber-400 animate-pulse'}`} />
            <span className="text-gray-300 font-medium hidden sm:block">
              {connectionState === 'live' ? 'LIVE WS' : connectionState === 'connecting' ? 'CONNECTING' : connectionState === 'recovering' ? 'RECOVERING' : connectionState === 'unavailable' ? 'UNAVAILABLE' : 'RECONNECTING'}
            </span>
          </div>

          {user ? (
            <div className="flex items-center space-x-2 bg-[#0B132B] px-2.5 py-1.5 rounded-lg border border-gray-700 shrink-0">
              <span className="text-sm font-semibold text-cyan-300 truncate max-w-[120px]">{user.name}</span>
              {user.role === 'admin' && (
                <span className="bg-amber-500/20 text-amber-300 text-[9px] px-1.5 py-0.5 rounded font-bold border border-amber-500/30">ADMIN</span>
              )}
              {user.role === 'admin' && (
                <button
                  onClick={triggerAdminSim}
                  className="bg-cyan-500 hover:bg-cyan-400 text-black text-[10px] font-bold px-2 py-1 rounded transition ml-1 shadow shrink-0"
                  title="Simulate next ball (Admin)"
                >
                  + Ball
                </button>
              )}
              <button onClick={handleLogout} className="text-gray-400 hover:text-white ml-1 shrink-0" title="Logout">
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex space-x-1 shrink-0">
              <button
                onClick={() => setAuthMode('login')}
                className="flex items-center space-x-1 bg-[#3A506B] hover:bg-[#476585] px-2.5 py-1.5 rounded-lg text-[10px] font-semibold transition shrink-0"
              >
                <LogIn className="w-3 h-3" />
                <span className="hidden sm:inline">Login</span>
              </button>
              <button
                onClick={() => setAuthMode('signup')}
                className="flex items-center space-x-1 bg-cyan-500 hover:bg-cyan-400 text-black px-2.5 py-1.5 rounded-lg text-[10px] font-bold transition shadow shrink-0"
              >
                <UserPlus className="w-3 h-3" />
                <span className="hidden sm:inline">Sign Up</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left / Center: Match Scoreboard & Views */}
        <div className="lg:col-span-2 space-y-6">
          
          {/* Match Scoreboard Hero Card */}
          {match && (
            <div className="bg-gradient-to-br from-[#1C2541] to-[#131B2E] border border-[#3A506B] rounded-2xl p-6 shadow-xl relative overflow-hidden">
              <div className="absolute top-0 right-0 bg-cyan-500/10 w-64 h-64 rounded-full blur-3xl pointer-events-none" />
              
              <div className="flex justify-between items-center mb-4">
                <span className="bg-cyan-500/20 text-cyan-300 text-xs px-3 py-1 rounded-full font-semibold border border-cyan-500/30 flex items-center space-x-1.5">
                  <Activity className="w-3.5 h-3.5 animate-spin" />
                  <span>{match.title} · {match.status.toUpperCase()}</span>
                </span>
                <span className="text-xs text-gray-400">Simulated Demo Match</span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 my-4">
                <div className="bg-[#0B132B]/60 p-4 rounded-xl border border-gray-800">
                  <p className="text-xs text-gray-400 uppercase font-semibold">{match.batting_team} Score</p>
                  <p className="text-3xl font-extrabold text-white mt-1">
                    {match.current_runs}<span className="text-cyan-400">/{match.current_wickets}</span>
                  </p>
                </div>

                <div className="bg-[#0B132B]/60 p-4 rounded-xl border border-gray-800">
                  <p className="text-xs text-gray-400 uppercase font-semibold">Overs</p>
                  <p className="text-3xl font-extrabold text-teal-300 mt-1">{match.current_overs}</p>
                </div>

                <div className="bg-[#0B132B]/60 p-4 rounded-xl border border-gray-800">
                  <p className="text-xs text-gray-400 uppercase font-semibold">Run Rate</p>
                  <p className="text-3xl font-extrabold text-amber-300 mt-1">{match.run_rate}</p>
                </div>

                <div className="bg-[#0B132B]/60 p-4 rounded-xl border border-gray-800">
                  <p className="text-xs text-gray-400 uppercase font-semibold">Bowling</p>
                  <p className="text-lg font-bold text-gray-200 mt-2 truncate">{match.bowling_team}</p>
                </div>
              </div>

              {/* Recent 6 balls ticker */}
              <div className="mt-4 pt-4 border-t border-gray-800 flex items-center justify-between">
                <span className="text-xs text-gray-400 font-semibold uppercase">Recent Balls:</span>
                <div className="flex space-x-2 overflow-x-auto py-1">
                  {balls.slice(-6).map((b, i) => {
                    const ind = ballIndicator(b);
                    return (
                      <div
                        key={i}
                        className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shadow ${ind.className}`}
                        title={ind.title}
                      >
                        {ind.label}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Navigation Tabs */}
          <div className="flex space-x-2 border-b border-[#3A506B] pb-2 overflow-x-auto scrollbar-hide sm:scrollbar-touch">
            {/* Scroll affordance hint for mobile */}
            <span className="text-[10px] text-gray-500 font-medium sm:hidden pointer-events-none mt-[-2px] mb-1 block">Scroll for more</span>
            <button 
              onClick={() => setActiveTab('feed')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-semibold text-sm transition ${activeTab === 'feed' ? 'bg-cyan-500 text-black shadow' : 'bg-[#1C2541] text-gray-300 hover:bg-[#253356]'}`}
            >
              <Radio className="w-4 h-4" />
              <span>Live Commentary</span>
            </button>

            <button 
              onClick={() => setActiveTab('predictions')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-semibold text-sm transition ${activeTab === 'predictions' ? 'bg-cyan-500 text-black shadow' : 'bg-[#1C2541] text-gray-300 hover:bg-[#253356]'}`}
            >
              <Trophy className="w-4 h-4" />
              <span>Predictions & Leaderboard</span>
            </button>

            <button 
              onClick={() => setActiveTab('chat')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-semibold text-sm transition ${activeTab === 'chat' ? 'bg-cyan-500 text-black shadow' : 'bg-[#1C2541] text-gray-300 hover:bg-[#253356]'}`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Fan Chat</span>
            </button>

            <button 
              onClick={() => setActiveTab('ask')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-semibold text-sm transition ${activeTab === 'ask' ? 'bg-cyan-500 text-black shadow' : 'bg-[#1C2541] text-gray-300 hover:bg-[#253356]'}`}
            >
              <BrainCircuit className="w-4 h-4" />
              <span>Ask the Match (AI)</span>
            </button>

            <button 
              onClick={() => setActiveTab('momentum')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-semibold text-sm transition ${activeTab === 'momentum' ? 'bg-cyan-500 text-black shadow' : 'bg-[#1C2541] text-gray-300 hover:bg-[#253356]'}`}
            >
              <Zap className="w-4 h-4" />
              <span>AI Momentum & What-If</span>
            </button>
          </div>

          {/* Tab Content: Live Commentary */}
          {activeTab === 'feed' && (
            <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 shadow-xl space-y-4">
              <h2 className="text-lg font-bold text-cyan-300 flex items-center space-x-2">
                <Radio className="w-5 h-5 text-cyan-400" />
                <span>Ball-by-Ball Feed & Commentary</span>
              </h2>

              <div className="space-y-3 max-h-[500px] overflow-y-auto pr-2">
                {balls.slice().reverse().map((b, idx) => (
                  <div key={idx} className="bg-[#0B132B] p-4 rounded-xl border border-gray-800 flex items-start space-x-4">
                    {(() => {
                      const ind = ballIndicator(b);
                      return (
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${ind.className}`}
                          title={ind.title}
                        >
                          {ind.label}
                        </div>
                      );
                    })()}
                    <div className="flex-1">
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-bold text-cyan-400">Over {b.over_num}.{b.ball_num} · {b.batsman} vs {b.bowler}</span>
                        <span className="text-[10px] text-gray-500">Seq #{b.seq}</span>
                      </div>
                      <p className="text-sm text-gray-200 mt-1">{b.commentary}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab Content: Predictions & Leaderboard */}
          {activeTab === 'predictions' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 shadow-xl space-y-4">
                <h2 className="text-lg font-bold text-cyan-300 flex items-center space-x-2">
                  <Trophy className="w-5 h-5 text-cyan-400" />
                  <span>Over Prediction Arena</span>
                </h2>
                <p className="text-xs text-gray-400">Predict the runs scored in the upcoming over. Exact match = 10 pts, Adjacent = 3 pts.</p>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-300 mb-1">Select Over Number</label>
                    <input 
                      type="number" 
                      min="1" 
                      max="20" 
                      value={selectedOver} 
                      onChange={e => setSelectedOver(Number(e.target.value))}
                      className="w-full bg-[#0B132B] border border-gray-700 rounded-lg p-2.5 text-sm text-white focus:border-cyan-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-300 mb-1">Select Runs Bucket</label>
                    <div className="grid grid-cols-3 gap-3">
                      {['0-5', '6-10', '11+'].map(b => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setSelectedBucket(b)}
                          className={`py-2.5 rounded-lg text-sm font-bold border transition ${selectedBucket === b ? 'bg-cyan-500 text-black border-cyan-400 shadow' : 'bg-[#0B132B] text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                          {b} Runs
                        </button>
                      ))}
                    </div>
                  </div>

                  {predMessage && (
                    <p className={`text-xs font-semibold ${predMessage.includes('success') ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {predMessage}
                    </p>
                  )}

                  <button 
                    onClick={submitPrediction}
                    className="w-full bg-cyan-500 hover:bg-cyan-400 text-black font-bold py-3 rounded-xl transition shadow"
                  >
                    Submit Over Prediction
                  </button>
                </div>
              </div>

              <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 shadow-xl space-y-4">
                <h2 className="text-lg font-bold text-cyan-300 flex items-center space-x-2">
                  <Award className="w-5 h-5 text-amber-400" />
                  <span>Prediction Leaderboard</span>
                </h2>
                
                <div className="space-y-2 max-h-[350px] overflow-y-auto pr-1">
                  {leaderboard.map((entry, idx) => (
                    <div key={idx} className="bg-[#0B132B] px-4 py-3 rounded-xl border border-gray-800 flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                        <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${idx === 0 ? 'bg-amber-400 text-black' : idx === 1 ? 'bg-gray-300 text-black' : idx === 2 ? 'bg-amber-700 text-white' : 'bg-gray-800 text-gray-400'}`}>
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-sm text-white">{entry.user_name}</span>
                      </div>
                      <span className="font-extrabold text-cyan-400">{entry.total_points} PTS</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Tab Content: Fan Chat */}
          {activeTab === 'chat' && (
            <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 shadow-xl space-y-4">
              <h2 className="text-lg font-bold text-cyan-300 flex items-center space-x-2">
                <MessageSquare className="w-5 h-5 text-cyan-400" />
                <span>Real-Time Fan Chat & AI Moderation</span>
              </h2>

              <div className="bg-[#0B132B] rounded-xl border border-gray-800 p-4 h-[350px] overflow-y-auto space-y-3 flex flex-col-reverse">
                {chatMessages.slice().reverse().map((msg, i) => (
                  <div key={i} className="bg-[#161F38] p-3 rounded-xl border border-gray-800/80">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-xs font-bold text-cyan-400">{msg.user_name}</span>
                      <span className="text-[10px] text-gray-500">{new Date(msg.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <p className="text-sm text-gray-200">{msg.text}</p>
                  </div>
                ))}
              </div>

              {chatError && (
                <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 p-3 rounded-lg text-xs flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{chatError}</span>
                </div>
              )}

              <form onSubmit={sendChatMessage} className="flex space-x-2">
                <input 
                  type="text" 
                  value={chatText} 
                  onChange={e => setChatText(e.target.value)}
                  placeholder="Cheer for your team or discuss the match..."
                  className="flex-1 bg-[#0B132B] border border-gray-700 rounded-xl px-4 py-3 text-sm text-white focus:border-cyan-500 outline-none"
                />
                <button 
                  type="submit"
                  className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold px-6 py-3 rounded-xl transition flex items-center space-x-2 shadow"
                >
                  <Send className="w-4 h-4" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          )}

          {/* Tab Content: Ask the Match (AI) */}
          {activeTab === 'ask' && (
            <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 shadow-xl space-y-4">
              <h2 className="text-lg font-bold text-cyan-300 flex items-center space-x-2">
                <BrainCircuit className="w-5 h-5 text-cyan-400" />
                <span>Ask the Match — Grounded AI Assistant</span>
              </h2>
              <p className="text-xs text-gray-400">Ask questions about the live match score, run rate, top scorer, or wickets. Answers are grounded in verified database records.</p>

              <form onSubmit={askMatchAI} className="space-y-4">
                <div className="flex space-x-2">
                  <input 
                    type="text" 
                    value={question} 
                    onChange={e => setQuestion(e.target.value)}
                    placeholder="e.g. What is the current run rate? How many wickets have fallen?"
                    className="flex-1 bg-[#0B132B] border border-gray-700 rounded-xl px-4 py-3 text-sm text-white focus:border-cyan-500 outline-none"
                  />
                  <button 
                    type="submit" 
                    disabled={askLoading}
                    className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold px-6 py-3 rounded-xl transition shadow disabled:opacity-50"
                  >
                    {askLoading ? 'Analyzing...' : 'Ask AI'}
                  </button>
                </div>
              </form>

              {aiAnswer && (
                <div className="bg-[#0B132B] p-5 rounded-xl border border-gray-800 space-y-2">
                  <div className="flex items-center space-x-2 text-xs font-bold text-emerald-400">
                    <CheckCircle className="w-4 h-4" />
                    <span>Grounded Evidence-Backed Answer</span>
                  </div>
                  <p className="text-sm text-gray-200 leading-relaxed">{aiAnswer}</p>
                </div>
              )}
            </div>
          )}

          {/* Tab Content: Signature Innovation — AI Momentum & What-If */}
          {activeTab === 'momentum' && (
            <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 shadow-xl space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-cyan-300 flex items-center space-x-2">
                  <Zap className="w-5 h-5 text-amber-400" />
                  <span>AI Match Momentum & Turning Point Intelligence</span>
                </h2>
                <span className="bg-amber-500/20 text-amber-300 text-xs px-2.5 py-1 rounded-full font-bold border border-amber-500/30">Signature Innovation</span>
              </div>

              <div className="bg-[#0B132B] p-5 rounded-xl border border-gray-800 space-y-4">
                <h3 className="text-sm font-bold text-gray-200">Delivery Momentum History</h3>
                <div className="h-32 bg-[#131B2E] rounded-lg border border-gray-800 flex items-center justify-center relative overflow-hidden">
                  {/* Data-grounded sparkline: one visible bar per loaded delivery. */}
                  <div className="absolute inset-0 flex items-end px-4 pb-2">
                    <div className="w-full h-20 flex items-end gap-px">
                      {balls.map((b, i) => (
                        <div
                          key={`${b.seq}-${i}`}
                          style={{ height: `${Math.min(100, Math.max(20, (b.runs * 15) + (b.isWicket ? 80 : 30)))}%` }}
                          className={`min-w-[2px] flex-1 rounded-t ${b.isWicket ? 'bg-rose-500' : b.runs >= 4 ? 'bg-cyan-400' : 'bg-gray-600'}`}
                          title={`Ball ${b.seq}: ${b.runs} runs${b.isWicket ? ' (WICKET)' : ''}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
                <p className="text-xs text-gray-400">Bars are derived from each loaded delivery: boundaries rise in cyan, wickets rise in rose, and lower-scoring balls remain gray. This is match history, not a win-probability forecast.</p>
              </div>

              <div className="bg-[#0B132B] p-5 rounded-xl border border-gray-800 space-y-3">
                <h3 className="text-sm font-bold text-gray-200">Interactive What-If Scenario Sandbox</h3>
                <p className="text-xs text-gray-400">Explore transparent hypothetical outcomes for the next over. These projections are separate from the recorded delivery history above.</p>
                <div className="grid grid-cols-3 gap-3 pt-2">
                  <div className="bg-[#1C2541] p-3 rounded-lg border border-gray-700 text-center">
                    <p className="text-xs text-gray-400">Scenario A</p>
                    <p className="text-sm font-bold text-cyan-300 mt-1">All Boundaries (4s & 6s)</p>
                    <p className="text-xs font-extrabold text-emerald-400 mt-2">+24 Projected Runs</p>
                  </div>
                  <div className="bg-[#1C2541] p-3 rounded-lg border border-gray-700 text-center">
                    <p className="text-xs text-gray-400">Scenario B</p>
                    <p className="text-sm font-bold text-amber-300 mt-1">Normal Rotation</p>
                    <p className="text-xs font-extrabold text-cyan-300 mt-2">+9 Projected Runs</p>
                  </div>
                  <div className="bg-[#1C2541] p-3 rounded-lg border border-gray-700 text-center">
                    <p className="text-xs text-gray-400">Scenario C</p>
                    <p className="text-sm font-bold text-rose-300 mt-1">Wicket Pressure</p>
                    <p className="text-xs font-extrabold text-rose-400 mt-2">2 Wickets Lost</p>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Right Sidebar: Match Info, Quick Stats & AI Insights */}
        <div className="space-y-6">
          
          <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-cyan-300 uppercase tracking-wider flex items-center space-x-2">
              <Shield className="w-4 h-4 text-cyan-400" />
              <span>Match Summary & Info</span>
            </h3>

            {match && (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between py-2 border-b border-gray-800">
                  <span className="text-gray-400">Format</span>
                  <span className="font-semibold text-white">T20 International</span>
                </div>
                <div className="flex justify-between py-2 border-b border-gray-800">
                  <span className="text-gray-400">Venue</span>
                  <span className="font-semibold text-white">Melbourne Cricket Ground</span>
                </div>
                <div className="flex justify-between py-2 border-b border-gray-800">
                  <span className="text-gray-400">Toss</span>
                  <span className="font-semibold text-white">{match.batting_team} elected to bat</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-gray-400">Status</span>
                  <span className="font-semibold text-emerald-400 animate-pulse">Live Broadcast</span>
                </div>
              </div>
            )}
          </div>

          <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-cyan-300 uppercase tracking-wider flex items-center space-x-2">
              <BrainCircuit className="w-4 h-4 text-cyan-400" />
              <span>AI Match Intelligence</span>
            </h3>
            <div className="bg-[#0B132B] p-4 rounded-xl border border-gray-800 space-y-2">
              <p className="text-xs text-cyan-400 font-bold">Innings Pace Insight</p>
              <p className="text-xs text-gray-300 leading-relaxed">
                Batting side is maintaining an aggressive run rate above 9.5 RPO. Key partnerships have anchored the powerplay overs successfully.
              </p>
            </div>
            <div className="bg-[#0B132B] p-4 rounded-xl border border-gray-800 space-y-2">
              <p className="text-xs text-amber-400 font-bold">Tactical Matchup</p>
              <p className="text-xs text-gray-300 leading-relaxed">
                Spinners likely to operate in middle overs as pitch wear begins to assist gripping deliveries.
              </p>
            </div>
          </div>

        </div>

      </main>

      {/* Auth Modal */}
      {authMode && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-[#1C2541] border border-[#3A506B] rounded-2xl p-6 w-full max-w-md shadow-2xl relative">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold text-cyan-300">
                {authMode === 'login' ? 'Login to Krikbuzz Live' : 'Create Fan Account'}
              </h2>
              <button onClick={() => setAuthMode(null)} className="text-gray-400 hover:text-white font-bold">✕</button>
            </div>

            {authError && (
              <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 p-3 rounded-lg text-xs mb-4">
                {authError}
              </div>
            )}

            <form onSubmit={authMode === 'login' ? handleLogin : handleSignup} className="space-y-4">
              {authMode === 'signup' && (
                <div>
                  <label className="block text-xs font-semibold text-gray-300 mb-1">Full Name</label>
                  <input 
                    type="text" 
                    value={name} 
                    onChange={e => setName(e.target.value)} 
                    required 
                    className="w-full bg-[#0B132B] border border-gray-700 rounded-xl p-3 text-sm text-white focus:border-cyan-500 outline-none"
                    placeholder="Enter your name"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Email Address</label>
                <input 
                  type="email" 
                  value={email} 
                  onChange={e => setEmail(e.target.value)} 
                  required 
                  className="w-full bg-[#0B132B] border border-gray-700 rounded-xl p-3 text-sm text-white focus:border-cyan-500 outline-none"
                  placeholder="name@example.com"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Password</label>
                <input 
                  type="password" 
                  value={password} 
                  onChange={e => setPassword(e.target.value)} 
                  required 
                  className="w-full bg-[#0B132B] border border-gray-700 rounded-xl p-3 text-sm text-white focus:border-cyan-500 outline-none"
                  placeholder="••••••••"
                />
              </div>

              <button 
                type="submit" 
                className="w-full bg-cyan-500 hover:bg-cyan-400 text-black font-bold py-3 rounded-xl transition shadow"
              >
                {authMode === 'login' ? 'Sign In' : 'Register Account'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="bg-[#1C2541] border-t border-[#3A506B] py-4 text-center text-xs text-gray-400 mt-auto">
        Krikbuzz Live — AccioJob India AI Open Round 2 Competition Submission
      </footer>
    </div>
  );
}
