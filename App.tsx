/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Pause, Play, ShoppingCart, Info, Home, RotateCcw } from 'lucide-react';

// --- Global Types & Constants ---
type GameState = 'menu' | 'playing' | 'gameover' | 'shop' | 'howto';
type WeaponType = 'laser' | 'double' | 'rocket';

interface ShopItem {
  id: string;
  name: string;
  desc: string;
  price: number;
  type: 'weapon' | 'upgrade' | 'skin';
}

const SHOP_ITEMS: ShopItem[] = [
  { id: 'double', name: 'DOUBLE SHOT', desc: 'Fire two bullets at once', price: 150, type: 'weapon' },
  { id: 'rocket', name: 'ROCKET LAUNCHER', desc: 'Homing missiles', price: 300, type: 'weapon' },
  { id: 'shield_up', name: 'HULL UPGRADE', desc: '+25 max health', price: 200, type: 'upgrade' },
  { id: 'rapid_up', name: 'RAPID FIRE MOD', desc: 'Faster fire rate', price: 250, type: 'upgrade' },
  { id: 'skin_red', name: 'CRIMSON WING', desc: 'Red ship skin', price: 100, type: 'skin' },
  { id: 'skin_gold', name: 'GOLD STRIKER', desc: 'Golden ship skin', price: 200, type: 'skin' },
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const [state, setState] = useState<GameState>('menu');
  const [score, setScore] = useState(0);
  const [level, setLevel] = useState(1);
  const [coins, setCoins] = useState(0);
  const [bestScore, setBestScore] = useState(0);
  const [paused, setPaused] = useState(false);
  const [totalCoins, setTotalCoins] = useState(0);
  const [ownedItems, setOwnedItems] = useState<string[]>(['default']);
  const [activeSkin, setActiveSkin] = useState('default');
  const [upgrades, setUpgrades] = useState<Record<string, boolean>>({});
  const [waveText, setWaveText] = useState('');
  const [showWaveText, setShowWaveText] = useState(false);
  const [bossHp, setBossHp] = useState(0);
  const [bossMaxHp, setBossMaxHp] = useState(1);
  const [bossFlash, setBossFlash] = useState(false);

  // HUD States
  const [hp, setHp] = useState(100);
  const [maxHp, setMaxHp] = useState(100);
  const [shield, setShield] = useState(0);
  const [currentWeapon, setCurrentWeapon] = useState<WeaponType>('laser');
  const [rapidFire, setRapidFire] = useState(false);
  const [combo, setCombo] = useState(0);
  const [comboMult, setComboMult] = useState(1);

  // Refs for game loop logic (to avoid stale closures)
  const gameData = useRef({
    state: 'menu' as GameState,
    score: 0,
    level: 1,
    coins: 0,
    hp: 100,
    maxHp: 100,
    shield: 0,
    weapon: 'laser' as WeaponType,
    weaponTimer: 0,
    rapidFire: false,
    rapidTimer: 0,
    combo: 0,
    comboTimer: 0,
    comboMult: 1,
    kills: 0,
    mouseX: 0,
    mouseY: 0,
    playerX: 0,
    playerY: 0,
    playerInvincible: 0,
    bullets: [] as any[],
    enemyBullets: [] as any[],
    enemies: [] as any[],
    powerups: [] as any[],
    particles: [] as any[],
    asteroids: [] as any[],
    stars: [] as any[],
    boss: null as any,
    waveActive: false,
    waveDelay: 0,
    asteroidTimer: 0,
    frameCount: 0,
    shake: 0,
    shakeX: 0,
    shakeY: 0,
  });

  // --- Audio Engine ---
  const getAudioCtx = () => {
    if (!audioCtxRef.current) {
      try {
        audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      } catch (e) {
        console.error('AudioContext not supported');
      }
    }
    return audioCtxRef.current;
  };

  const playTone = (freq: number, type: OscillatorType, duration: number, vol = 0.3, startFreq: number | null = null) => {
    const ac = getAudioCtx();
    if (!ac) return;
    try {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.type = type;
      const now = ac.currentTime;
      osc.frequency.setValueAtTime(startFreq || freq, now);
      if (startFreq) osc.frequency.exponentialRampToValueAtTime(freq, now + duration * 0.5);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.start(now);
      osc.stop(now + duration);
    } catch (e) {}
  };

  const playNoise = (duration: number, vol = 0.15, hipass = 800) => {
    const ac = getAudioCtx();
    if (!ac) return;
    try {
      const buf = ac.createBuffer(1, ac.sampleRate * duration, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1);
      const src = ac.createBufferSource();
      src.buffer = buf;
      const filt = ac.createBiquadFilter();
      filt.type = 'highpass';
      filt.frequency.value = hipass;
      const gain = ac.createGain();
      src.connect(filt);
      filt.connect(gain);
      gain.connect(ac.destination);
      const now = ac.currentTime;
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      src.start(now);
      src.stop(now + duration);
    } catch (e) {}
  };

  const playSound = (name: string) => {
    switch (name) {
      case 'shoot': playTone(900, 'square', 0.07, 0.12, 1400); break;
      case 'hit': playTone(300, 'square', 0.06, 0.18, 500); break;
      case 'enemyDie': playTone(200, 'sawtooth', 0.12, 0.22, 600); playNoise(0.1, 0.1, 400); break;
      case 'playerHit': playTone(80, 'sawtooth', 0.2, 0.35, 200); playNoise(0.2, 0.2, 100); break;
      case 'shieldHit': playTone(600, 'sine', 0.15, 0.2, 900); break;
      case 'powerup': playTone(440, 'sine', 0.08, 0.2, 330); playTone(550, 'sine', 0.12, 0.2, 440); playTone(660, 'sine', 0.15, 0.2, 550); break;
      case 'coin': playTone(880, 'sine', 0.1, 0.18, 660); break;
      case 'bossSpawn': for (let i = 0; i < 4; i++) setTimeout(() => playTone(80 + i * 30, 'sawtooth', 0.25, 0.3), i * 120); break;
      case 'bossDie': for (let i = 0; i < 6; i++) setTimeout(() => { playTone(400 - i * 50, 'sawtooth', 0.3, 0.35); playNoise(0.25, 0.25, 100); }, i * 150); break;
      case 'waveClear': playTone(523, 'sine', 0.12, 0.25); playTone(659, 'sine', 0.16, 0.25); playTone(784, 'sine', 0.2, 0.3); break;
    }
  };

  // --- Initial Load ---
  useEffect(() => {
    const savedBest = parseInt(localStorage.getItem('galaxyBestScore') || '0');
    setBestScore(savedBest);
    const savedGold = parseInt(localStorage.getItem('gCoins') || '0');
    setTotalCoins(savedGold);
    setOwnedItems(JSON.parse(localStorage.getItem('gOwned') || '["default"]'));
    setActiveSkin(localStorage.getItem('gSkin') || 'default');
    setUpgrades(JSON.parse(localStorage.getItem('gUpgrades') || '{}'));
  }, []);

  // --- Game Loop Management ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;

    const handleResize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      
      // Re-init stars on resize
      gameData.current.stars = [];
      for (let i = 0; i < 150; i++) {
        gameData.current.stars.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: Math.random() * 1.5 + 0.2,
          speed: Math.random() * 100 + 50,
          opacity: Math.random()
        });
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();

    const spawnExplosion = (x: number, y: number, color = '#ff8800', big = false) => {
      const count = big ? 60 : 25;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (Math.random() * 300 + 100) * (big ? 1.5 : 1);
        gameData.current.particles.push({
          x, y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color,
          life: (big ? 1.5 : 0.8) * (0.5 + Math.random()),
          maxLife: big ? 1.5 : 0.8,
          size: (big ? 5 : 3) * (0.5 + Math.random()),
          glow: true
        });
      }
      gameData.current.shake = Math.max(gameData.current.shake, big ? 15 : 6);
    };

    const drawPlayer = (pX: number, pY: number) => {
      const gd = gameData.current;
      const t = gd.frameCount * 0.1;
      const skin = activeSkin;
      const colors: any = { 
        default: ['#00b4ff', '#00d2ff', '#0055aa'], 
        red: ['#ff3a6e', '#ff6b9e', '#aa0022'], 
        gold: ['#ffd700', '#fff080', '#ccac00'] 
      };
      const c = colors[skin] || colors.default;

      ctx.save();
      ctx.translate(pX, pY);

      // Thusters glow
      const thrusterY = 20 + Math.sin(t * 2) * 4;
      ctx.shadowBlur = 15;
      ctx.shadowColor = '#00f0ff';
      ctx.fillStyle = '#44ffffaa';
      ctx.beginPath();
      ctx.moveTo(-10, 15); ctx.lineTo(0, 15 + thrusterY); ctx.lineTo(10, 15);
      ctx.fill();

      // Main Body
      ctx.shadowBlur = 10;
      ctx.shadowColor = c[0];
      ctx.fillStyle = c[0];
      ctx.beginPath();
      ctx.moveTo(0, -22); // nose
      ctx.lineTo(-6, -10);
      ctx.lineTo(-24, 6); // left wing tip
      ctx.lineTo(-8, 8);
      ctx.lineTo(-12, 20); // left rear
      ctx.lineTo(0, 14); // rear center
      ctx.lineTo(12, 20); // right rear
      ctx.lineTo(8, 8);
      ctx.lineTo(24, 6); // right wing tip
      ctx.lineTo(6, -10);
      ctx.closePath();
      ctx.fill();

      // Cockpit
      ctx.fillStyle = '#ffffffbb';
      ctx.beginPath();
      ctx.ellipse(0, -5, 4, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wing Accents
      ctx.strokeStyle = '#ffffff55';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-18, 5); ctx.lineTo(-8, 0);
      ctx.moveTo(18, 5); ctx.lineTo(8, 0);
      ctx.stroke();

      if (gd.shield > 0) {
        ctx.strokeStyle = '#00f0ff';
        ctx.lineWidth = 2;
        ctx.shadowBlur = 20;
        ctx.shadowColor = '#00f0ff';
        ctx.beginPath();
        const shieldPulse = Math.sin(t) * 2 + 32;
        ctx.arc(0, 0, shieldPulse, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    };

    const drawEnemy = (e: any) => {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.shadowBlur = 12;
      ctx.shadowColor = e.color;
      ctx.fillStyle = e.color;

      if (e.type === 'small') {
        // Bee-like path
        ctx.beginPath();
        ctx.moveTo(0, -e.size);
        ctx.lineTo(-e.size, -e.size * 0.5);
        ctx.lineTo(-e.size * 1.2, e.size * 0.5);
        ctx.lineTo(0, e.size);
        ctx.lineTo(e.size * 1.2, e.size * 0.5);
        ctx.lineTo(e.size, -e.size * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff4';
        ctx.beginPath();
        ctx.arc(-e.size * 0.5, -e.size * 0.5, e.size * 0.4, 0, Math.PI * 2);
        ctx.arc(e.size * 0.5, -e.size * 0.5, e.size * 0.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'fast') {
        // Interceptor path
        ctx.beginPath();
        ctx.moveTo(0, e.size * 1.2);
        ctx.lineTo(-e.size * 0.6, -e.size);
        ctx.lineTo(0, -e.size * 0.2);
        ctx.lineTo(e.size * 0.6, -e.size);
        ctx.closePath();
        ctx.fill();
      } else if (e.type === 'tank') {
          // Heavy beetle
          ctx.beginPath();
          ctx.ellipse(0, 0, e.size * 1.2, e.size, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0008';
          ctx.fillRect(-e.size*0.4, e.size*0.2, e.size*0.8, e.size*0.4);
      } else {
        // Star pattern
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
          ctx.lineTo(Math.cos(a) * e.size, Math.sin(a) * e.size);
          const a2 = ((i + 0.5) / 5) * Math.PI * 2 - Math.PI / 2;
          ctx.lineTo(Math.cos(a2) * e.size * 0.5, Math.sin(a2) * e.size * 0.5);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Shine overlay
      ctx.fillStyle = '#fff3';
      ctx.beginPath();
      ctx.arc(-e.size * 0.3, -e.size * 0.3, e.size * 0.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const drawBoss = (b: any) => {
      ctx.save();
      ctx.translate(b.x, b.y);
      const t = gameData.current.frameCount * 0.05;
      
      ctx.shadowBlur = 30;
      ctx.shadowColor = b.color;
      
      // Mechanical hull based on type
      ctx.fillStyle = b.flashTimer > 0 ? '#fff' : '#222';
      ctx.beginPath();
      if (b.type === 'PHANTOM') {
        ctx.moveTo(0, -b.h/2); ctx.lineTo(-b.w/2, 0); ctx.lineTo(0, b.h/2); ctx.lineTo(b.w/2, 0);
      } else if (b.type === 'GOLIATH') {
        ctx.rect(-b.w/2, -b.h/2, b.w, b.h);
      } else if (b.type === 'EMPEROR') {
        ctx.moveTo(0, -b.h/2); ctx.lineTo(-b.w/2, b.h/2); ctx.lineTo(b.w/2, b.h/2);
      } else {
        ctx.moveTo(0, -b.h/2);
        ctx.lineTo(-b.w/2, -b.h/4);
        ctx.lineTo(-b.w/2 + 20, b.h/2);
        ctx.lineTo(b.w/2 - 20, b.h/2);
        ctx.lineTo(b.w/2, -b.h/4);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 4;
      ctx.stroke();

      // Glowing core (different colors for different bosses)
      const coreSize = 25 + Math.sin(t * 3) * 5;
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, coreSize);
      grad.addColorStop(0, '#fff');
      grad.addColorStop(0.3, b.flashTimer > 0 ? '#fff' : b.color);
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, coreSize, 0, Math.PI * 2);
      ctx.fill();

      // Weapon pods (visual variation)
      ctx.fillStyle = b.flashTimer > 0 ? '#fff' : '#333';
      const podW = 30; const podH = 50;
      if (b.type === 'PHANTOM') {
          ctx.fillRect(-b.w/2 - podW, -podH/2, podW, podH);
          ctx.fillRect(b.w/2, -podH/2, podW, podH);
      } else {
          ctx.fillRect(-b.w/2 - podW, -podH/2 + Math.sin(t) * 10, podW, podH);
          ctx.fillRect(b.w/2, -podH/2 + Math.sin(t + Math.PI) * 10, podW, podH);
      }
      ctx.strokeStyle = b.color;
      if (b.type !== 'PHANTOM') {
        ctx.strokeRect(-b.w/2 - podW, -podH/2 + Math.sin(t) * 10, podW, podH);
        ctx.strokeRect(b.w/2, -podH/2 + Math.sin(t + Math.PI) * 10, podW, podH);
      } else {
        ctx.strokeRect(-b.w/2 - podW, -podH/2, podW, podH);
        ctx.strokeRect(b.w/2, -podH/2, podW, podH);
      }

      ctx.restore();
    };

    const spawnPowerup = (x: number, y: number) => {
      const types = ['health', 'shield', 'double', 'rapid', 'rocket', 'coin', 'coin', 'coin'];
      const t = types[Math.floor(Math.random() * types.length)];
      const colors: any = { health: '#ff3a6e', shield: '#00f0ff', double: '#ffcc00', rapid: '#ff44ff', rocket: '#ff6600', coin: '#ffd700' };
      gameData.current.powerups.push({ x, y, vy: 80, type: t, color: colors[t], phase: 0 });
    };

    const spawnWave = () => {
      const gd = gameData.current;
      const { level } = gd;
      const waveEnemyTypes = [
        { type: 'small', speed: 120, health: 5, color: '#00ffaa', size: 14, score: 20, shoot: false },
        { type: 'fast', speed: 220, health: 3, color: '#ff88ff', size: 11, score: 25, shoot: false },
        { type: 'tank', speed: 60, health: 15, color: '#ff4400', size: 20, score: 50, shoot: true },
        { type: 'shooter', speed: 90, health: 8, color: '#aa44ff', size: 16, score: 40, shoot: true },
      ];

      const isBoss = level % 5 === 0;
      if (isBoss) {
        const bossIndex = (level / 5) - 1;
        const bossConfigs = [
          { type: 'DESTROYER', color: '#ff0055', w: 120, h: 90, health: 5000, spawnRate: 5 },
          { type: 'PHANTOM', color: '#00f0ff', w: 100, h: 110, health: 6000, spawnRate: 6 },
          { type: 'GOLIATH', color: '#44ff00', w: 150, h: 100, health: 8000, spawnRate: 4 },
          { type: 'EMPEROR', color: '#ffd700', w: 140, h: 120, health: 10000, spawnRate: 4.5 }
        ];
        const config = bossConfigs[bossIndex % bossConfigs.length] || bossConfigs[0];
        
        gd.boss = {
          ...config,
          x: canvas.width / 2, y: -100, targetX: canvas.width / 2,
          phase: 0, shootTimer: 2, moveTimer: 0, enraged: false,
          flashTimer: 0, spawnTimer: 2, maxHealth: config.health
        };
        setBossHp(config.health);
        setBossMaxHp(config.health);
        playSound('bossSpawn');
        setWaveText(`⚠ BOSS: ${config.type} ⚠`);
      } else {
        const tier = Math.min(Math.floor((level - 1) / 3), waveEnemyTypes.length - 1);
        const pool = waveEnemyTypes.slice(0, tier + 1);
        const count = Math.min(8 + level * 2, 28);
        const cols = Math.min(colsCount(count), 8);
        
        for (let i = 0; i < count; i++) {
          const t = pool[Math.floor(Math.random() * pool.length)];
          const row = Math.floor(i / cols);
          const col = i % cols;
          
          // Level-based color shifting for variety
          const hue = (level * 70 + (t.type === 'fast' ? 40 : t.type === 'tank' ? 140 : t.type === 'shooter' ? 220 : 0)) % 360;
          const dynamicColor = `hsl(${hue}, 100%, 60%)`;

          gd.enemies.push({
            x: (canvas.width / (cols + 1)) * (col + 1),
            y: -100 - row * 85,
            vx: 0, vy: t.speed * (0.8 + Math.random() * 0.4) * (1 + level * 0.05),
            type: t.type, health: t.health + Math.floor(level * 0.8),
            color: dynamicColor, size: t.size, score: t.score,
            shoot: t.shoot, shootTimer: (1 + Math.random() * 2.5) / (1 + level * 0.05), 
            phase: Math.random() * Math.PI * 2
          });
        }
        setWaveText(`WAVE ${level}`);
      }
      gd.waveActive = true;
      setShowWaveText(true);
      setTimeout(() => setShowWaveText(false), 2500);
    };

    function colsCount(n: number) {
      if (n <= 4) return n;
      if (n <= 8) return 4;
      return 6;
    }

    const update = (dt: number) => {
      const gd = gameData.current;
      if (gd.state !== 'playing' || paused) return;

      gd.frameCount++;

      // Meteorites Update
      gd.asteroidTimer -= dt;
      if (gd.asteroidTimer <= 0) {
        gd.asteroids.push({
          x: Math.random() * canvas.width,
          y: -50,
          vx: (Math.random() - 0.5) * 100,
          vy: 100 + Math.random() * 150,
          size: 20 + Math.random() * 30,
          health: 3,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 2
        });
        gd.asteroidTimer = Math.max(0.5, 3 - (gd.level * 0.1));
      }

      for (let i = gd.asteroids.length - 1; i >= 0; i--) {
        const a = gd.asteroids[i];
        a.y += a.vy * dt;
        a.x += a.vx * dt;
        a.rot += a.rotSpeed * dt;
        if (a.y > canvas.height + 50) { gd.asteroids.splice(i, 1); continue; }

        if (Math.hypot(a.x - gd.playerX, a.y - gd.playerY) < a.size + 15) {
          if (gd.playerInvincible <= 0) {
            gd.hp -= 25;
            gd.playerInvincible = 1.0;
            spawnExplosion(a.x, a.y, '#888', true);
            gd.asteroids.splice(i, 1);
            playSound('playerHit');
          }
        }
      }

      // Stars Update
      for (const s of gd.stars) {
        s.y += s.speed * dt;
        if (s.y > canvas.height) {
          s.y = -5;
          s.x = Math.random() * canvas.width;
        }
      }

      // Camera shake
      if (gd.shake > 0) {
        gd.shake = Math.max(0, gd.shake - dt * 40);
        gd.shakeX = (Math.random() - 0.5) * gd.shake;
        gd.shakeY = (Math.random() - 0.5) * gd.shake;
      } else {
        gd.shakeX = 0;
        gd.shakeY = 0;
      }

      // Player Movement - snap to mouse X but follow Y slightly for game feel
      const targetX = gd.mouseX;
      gd.playerX += (targetX - gd.playerX) * Math.min(1, dt * 15);
      gd.playerX = Math.max(22, Math.min(canvas.width - 22, gd.playerX));
      gd.playerY += (canvas.height * 0.85 - gd.playerY) * dt * 5;

      // Shooting
      gd.playerInvincible = Math.max(0, gd.playerInvincible - dt);
      const fireRate = gd.rapidFire ? 0.07 : 0.16;
      gd.waveDelay -= dt;

      if (gd.frameCount % Math.round(fireRate * 60) === 0) {
        const x = gd.playerX, y = gd.playerY - 22;
        if (gd.weapon === 'rocket' && gd.weaponTimer > 0) {
          gd.bullets.push({ x: x - 20, y, vx: -50, vy: -500, type: 'rocket', color: '#ff6600', dmg: 20 });
          gd.bullets.push({ x: x + 20, y, vx: 50, vy: -500, type: 'rocket', color: '#ff6600', dmg: 20 });
        } else if (gd.weapon === 'double' && gd.weaponTimer > 0) {
          gd.bullets.push({ x: x - 14, y, vx: 0, vy: -800, type: 'laser', color: '#ffcc00', dmg: 20 });
          gd.bullets.push({ x: x + 14, y, vx: 0, vy: -800, type: 'laser', color: '#ffcc00', dmg: 20 });
        } else {
          gd.bullets.push({ x, y, vx: 0, vy: -800, type: 'laser', color: '#00ccff', dmg: 20 });
        }
        playSound('shoot');
      }

      // Weapon timers
      if (gd.weaponTimer > 0) {
        gd.weaponTimer -= dt;
        if (gd.weaponTimer <= 0) gd.weapon = 'laser';
      }
      if (gd.rapidTimer > 0) {
        gd.rapidTimer -= dt;
        if (gd.rapidTimer <= 0) gd.rapidFire = false;
      }
      if (gd.comboTimer > 0) {
        gd.comboTimer -= dt;
        if (gd.comboTimer <= 0) { gd.combo = 0; gd.comboMult = 1; }
      }

      // Wave Check
      if (!gd.waveActive) {
        if (gd.waveDelay <= 0) spawnWave();
      }

      // Bullets Update
      for (let i = gd.bullets.length - 1; i >= 0; i--) {
        const b = gd.bullets[i];
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.y < -50 || b.x < -50 || b.x > canvas.width + 50) { gd.bullets.splice(i, 1); continue; }

        let hit = false;
        // Check enemies
        for (let j = gd.enemies.length - 1; j >= 0; j--) {
          const e = gd.enemies[j];
          if (Math.abs(b.x - e.x) < e.size * 1.2 && Math.abs(b.y - e.y) < e.size * 1.2) {
            e.health -= b.dmg || 1;
            spawnExplosion(b.x, b.y, e.color, false);
            if (e.health <= 0) {
              spawnExplosion(e.x, e.y, e.color, true);
              gd.score += e.score * gd.comboMult;
              gd.kills++;
              gd.combo++;
              gd.comboTimer = 3.5;
              gd.comboMult = Math.min(1 + Math.floor(gd.combo / 5), 10);
              if (Math.random() < 0.25) spawnPowerup(e.x, e.y);
              gd.enemies.splice(j, 1);
              playSound('enemyDie');
            } else {
              playSound('hit');
            }
            hit = true; break;
          }
        }
        if (hit) { gd.bullets.splice(i, 1); continue; }

        // Check Asteroids
        for (let j = gd.asteroids.length - 1; j >= 0; j--) {
          const a = gd.asteroids[j];
          if (Math.hypot(b.x - a.x, b.y - a.y) < a.size) {
            a.health -= b.dmg || 1;
            spawnExplosion(b.x, b.y, '#888', false);
            if (a.health <= 0) {
              spawnExplosion(a.x, a.y, '#555', true);
              gd.score += 50;
              gd.asteroids.splice(j, 1);
            }
            hit = true; break;
          }
        }
        if (hit) { gd.bullets.splice(i, 1); continue; }

        // Check boss
        if (gd.boss && Math.abs(b.x - gd.boss.x) < (gd.boss.w / 2 + 20) && Math.abs(b.y - gd.boss.y) < (gd.boss.h / 2 + 20)) {
          gd.boss.health -= b.dmg || 20;
          gd.boss.flashTimer = 0.05;
          spawnExplosion(b.x, b.y, gd.boss.color, false);
          if (gd.boss.health <= 0) {
            spawnExplosion(gd.boss.x, gd.boss.y, gd.boss.color, true);
            gd.score += 2000 * gd.comboMult;
            gd.boss = null;
            gd.level++;
            gd.waveActive = false;
            gd.waveDelay = 4;
            gd.coins += 25;
            playSound('bossDie');
          }
          gd.bullets.splice(i, 1);
        }
      }

      // Enemy Bullets
      for (let i = gd.enemyBullets.length - 1; i >= 0; i--) {
        const b = gd.enemyBullets[i];
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.y > canvas.height + 50) { gd.enemyBullets.splice(i, 1); continue; }
        
        if (Math.hypot(b.x - gd.playerX, b.y - gd.playerY) < 18) {
          if (gd.playerInvincible <= 0) {
            if (gd.shield > 0) { 
              gd.shield = Math.max(0, gd.shield - 25);
              playSound('shieldHit');
            } else { 
              gd.hp -= 15;
              playSound('playerHit');
            }
            gd.playerInvincible = 1.0;
            gd.enemyBullets.splice(i, 1);
            gd.shake = 10;
          }
        }
      }

      // Enemies Update
      for (let i = gd.enemies.length - 1; i >= 0; i--) {
        const e = gd.enemies[i];
        e.phase += dt;
        if (e.type === 'fast' || e.type === 'small') {
          e.x += Math.sin(e.phase * 2.5) * 80 * dt;
        }
        e.y += e.vy * dt;
        e.x += e.vx * dt;

        if (e.y > canvas.height + 80) { gd.enemies.splice(i, 1); continue; }

        if (e.shoot) {
          e.shootTimer -= dt;
          if (e.shootTimer <= 0) {
            const dx = gd.playerX - e.x, dy = gd.playerY - e.y;
            const dist = Math.hypot(dx, dy) || 1;
            gd.enemyBullets.push({ x: e.x, y: e.y + e.size, vx: dx/dist * 250, vy: dy/dist * 250, type: 'orb', color: e.color });
            e.shootTimer = 2.5 + Math.random() * 2;
          }
        }

        if (Math.hypot(e.x - gd.playerX, e.y - gd.playerY) < (e.size + 20)) {
           if (gd.playerInvincible <= 0) {
             if (gd.shield > 0) gd.shield = 0; else gd.hp -= 30;
             gd.playerInvincible = 1.5;
             spawnExplosion(e.x, e.y, e.color, true);
             gd.enemies.splice(i, 1);
             playSound('playerHit');
           }
        }
      }

      // Boss Update
      if (gd.boss) {
        const b = gd.boss;
        b.phase += dt;
        b.flashTimer = Math.max(0, b.flashTimer - dt);
        b.x += (b.targetX - b.x) * dt * 1.5;
        b.y = 120 + Math.sin(b.phase) * 30;
        b.moveTimer -= dt;
        if (b.moveTimer <= 0) {
          b.targetX = 100 + Math.random() * (canvas.width - 200);
          b.moveTimer = 3;
        }

        // Spawn minions (Askarlarni chaqirish)
        b.spawnTimer -= dt;
        if (b.spawnTimer <= 0) {
          const spawnCount = b.enraged ? 4 : 2;
          // Level-based color for minions
          const minionHue = (level * 70) % 360;
          const minionColor = `hsl(${minionHue}, 100%, 70%)`;
          
          for (let i = 0; i < spawnCount; i++) {
            gd.enemies.push({
              x: b.x + (Math.random() - 0.5) * 100,
              y: b.y + 40,
              vx: (Math.random() - 0.5) * 60, 
              vy: 120 + Math.random() * 60,
              type: 'small', 
              health: 12, 
              color: b.color === '#ffd700' ? '#ffd700' : minionColor, 
              size: 14, 
              score: 30, 
              shoot: false, 
              phase: Math.random() * Math.PI * 2
            });
          }
          b.spawnTimer = b.spawnRate || 4;
        }

        b.shootTimer -= dt;
        if (b.shootTimer <= 0) {
          // Circular spread
          const count = b.enraged ? 12 : 8;
          for (let k = 0; k < count; k++) {
            const angle = (k / count) * Math.PI * 2 + b.phase;
            gd.enemyBullets.push({ x: b.x, y: b.y, vx: Math.cos(angle) * 200, vy: Math.sin(angle) * 200, color: '#00ff00' });
          }
          b.shootTimer = b.enraged ? 1.5 : 2.5;
        }
        if (b.health < b.maxHealth * 0.3) b.enraged = true;
      }

      // Powerups Update
      for (let i = gd.powerups.length - 1; i >= 0; i--) {
        const p = gd.powerups[i];
        p.y += p.vy * dt;
        p.phase += dt;
        if (p.y > canvas.height + 50) { gd.powerups.splice(i, 1); continue; }
        if (Math.hypot(p.x - gd.playerX, p.y - gd.playerY) < 35) {
          if (p.type === 'health') gd.hp = Math.min(gd.maxHp, gd.hp + 40);
          if (p.type === 'shield') gd.shield = 100;
          if (p.type === 'double') { gd.weapon = 'double'; gd.weaponTimer = 12; }
          if (p.type === 'rapid') { gd.rapidFire = true; gd.rapidTimer = 10; }
          if (p.type === 'rocket') { gd.weapon = 'rocket'; gd.weaponTimer = 10; }
          if (p.type === 'coin') { gd.coins += 2; gd.score += 200; }
          gd.powerups.splice(i, 1);
          playSound('powerup');
        }
      }

      // Particles Update
      for (let i = gd.particles.length - 1; i >= 0; i--) {
        const p = gd.particles[i];
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= 0.98; p.vy *= 0.98;
        p.life -= dt;
        if (p.life <= 0) gd.particles.splice(i, 1);
      }

      // Wave clear check
      if (gd.waveActive && gd.enemies.length === 0 && !gd.boss) {
        gd.waveActive = false;
        gd.level++;
        gd.waveDelay = 2.5;
        gd.coins += 5;
        playSound('waveClear');
      }

      // Death check
      if (gd.hp <= 0 && gd.state === 'playing') {
        setScore(gd.score);
        setLevel(gd.level);
        setCoins(gd.coins);
        setTotalCoins(prev => {
          const newTotal = prev + gd.coins;
          localStorage.setItem('gCoins', newTotal.toString());
          return newTotal;
        });
        if (gd.score > bestScore) {
          setBestScore(gd.score);
          localStorage.setItem('galaxyBestScore', gd.score.toString());
        }
        setState('gameover');
        gd.state = 'gameover';
      }

      // Sync React state for HUD
      setHp(gd.hp); setMaxHp(gd.maxHp); setScore(gd.score); setLevel(gd.level);
      setCoins(gd.coins); setShield(gd.shield); setCurrentWeapon(gd.weapon);
      setRapidFire(gd.rapidFire); setCombo(gd.combo); setComboMult(gd.comboMult);
      if (gd.boss) {
        setBossHp(gd.boss.health);
        setBossMaxHp(gd.boss.maxHealth);
      }
    };

    const draw = () => {
      const gd = gameData.current;
      ctx.fillStyle = '#000008';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      
      ctx.save();
      ctx.translate(gd.shakeX, gd.shakeY);

      // Parallax Stars
      for (const s of gd.stars) {
        const alpha = 0.5 + Math.sin(gd.frameCount * 0.05 + s.x) * 0.5;
        ctx.fillStyle = `rgba(255, 255, 255, ${s.opacity * alpha})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw Asteroids
      for (const a of gd.asteroids) {
        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.rotate(a.rot);
        ctx.fillStyle = '#444';
        ctx.strokeStyle = '#666';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          const r = a.size * (0.8 + Math.random() * 0.4);
          ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Draw everything else
      for (const p of gd.powerups) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.phase);
        ctx.shadowBlur = 15; ctx.shadowColor = p.color;
        ctx.fillStyle = p.color;
        ctx.fillRect(-8, -8, 16, 16);
        ctx.restore();
      }

      for (const e of gd.enemies) drawEnemy(e);
      if (gd.boss) drawBoss(gd.boss);

      for (const b of gd.bullets) {
        ctx.shadowBlur = 10; ctx.shadowColor = b.color;
        ctx.fillStyle = b.color;
        if (b.type === 'rocket') {
          ctx.fillRect(b.x - 4, b.y - 10, 8, 20);
        } else {
          ctx.fillRect(b.x - 2, b.y - 12, 4, 24);
        }
      }

      for (const b of gd.enemyBullets) {
        ctx.shadowBlur = 12; ctx.shadowColor = b.color;
        ctx.fillStyle = b.color;
        ctx.beginPath(); ctx.arc(b.x, b.y, 6, 0, Math.PI * 2); ctx.fill();
      }

      if (gd.state === 'playing') {
        const isInv = gd.playerInvincible > 0 && Math.floor(gd.frameCount / 4) % 2 === 0;
        if (!isInv) drawPlayer(gd.playerX, gd.playerY);
      }

      for (const p of gd.particles) {
        ctx.globalAlpha = p.life / p.maxLife;
        ctx.fillStyle = p.color;
        if (p.glow) { ctx.shadowBlur = 10; ctx.shadowColor = p.color; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
      }

      ctx.restore();
    };

    let lastTimestamp = 0;
    const loop = (timestamp: number) => {
      const dt = (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;
      update(Math.min(dt, 0.1));
      draw();
      animationFrameId = requestAnimationFrame(loop);
    };

    animationFrameId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
    };
  }, [paused, activeSkin, bestScore]); // Re-run loop when paused changes to keep scope fresh if needed or just use refs

  // --- Input Handlers ---
  const handleMouseMove = (e: React.MouseEvent) => {
    gameData.current.mouseX = e.clientX;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    gameData.current.mouseX = e.touches[0].clientX;
  };

  // --- Menu Handlers ---
  const startGame = () => {
    const gd = gameData.current;
    gd.state = 'playing';
    gd.score = 0;
    gd.level = 1;
    gd.coins = 0;
    gd.hp = upgrades.shield_up ? 125 : 100;
    gd.maxHp = upgrades.shield_up ? 125 : 100;
    gd.shield = 0;
    gd.weapon = 'laser';
    gd.weaponTimer = 0;
    gd.rapidFire = false;
    gd.combo = 0;
    gd.kills = 0;
    gd.playerX = window.innerWidth / 2;
    gd.playerY = window.innerHeight * 0.8;
    gd.bullets = [];
    gd.enemyBullets = [];
    gd.enemies = [];
    gd.boss = null;
    gd.waveActive = false;
    gd.waveDelay = 1;
    setState('playing');
    setPaused(false);
  };

  const openShop = () => setState('shop');
  const openHowTo = () => setState('howto');
  const goBackToMenu = () => setState('menu');

  const buyItem = (item: ShopItem) => {
    if (totalCoins < item.price) return;
    const newTotal = totalCoins - item.price;
    setTotalCoins(newTotal);
    localStorage.setItem('gCoins', newTotal.toString());

    if (item.type === 'skin') {
      const newOwned = [...ownedItems, item.id];
      setOwnedItems(newOwned);
      localStorage.setItem('gOwned', JSON.stringify(newOwned));
      const skin = item.id === 'skin_red' ? 'red' : item.id === 'skin_gold' ? 'gold' : 'default';
      setActiveSkin(skin);
      localStorage.setItem('gSkin', skin);
    } else {
      const newOwned = [...ownedItems, item.id];
      setOwnedItems(newOwned);
      localStorage.setItem('gOwned', JSON.stringify(newOwned));
      const newUpgrades = { ...upgrades, [item.id]: true };
      setUpgrades(newUpgrades);
      localStorage.setItem('gUpgrades', JSON.stringify(newUpgrades));
    }
  };

  return (
    <div id="gameContainer" className="relative w-screen h-screen bg-black select-none overflow-hidden" onMouseMove={handleMouseMove} onTouchMove={handleTouchMove}>
      <canvas ref={canvasRef} className="block touch-none" />

      {/* Star Background Mockup (CSS) */}
      <div className="stars-bg absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden">
        <div className="nebula absolute w-[400px] h-[400px] bg-[#0040ff] top-[10%] left-[5%] animate-[nebDrift_20s_ease-in-out_infinite_alternate]"></div>
        <div className="nebula absolute w-[300px] h-[300px] bg-[#8800ff] top-[50%] right-[5%] animate-[nebDrift_25s_ease-in-out_infinite_alternate-reverse]"></div>
        <div className="nebula absolute w-[250px] h-[250px] bg-[#ff0088] top-[70%] left-[30%] animate-[nebDrift_18s_ease-in-out_infinite_alternate]"></div>
      </div>

      {/* Main Menu */}
      {state === 'menu' && (
        <div className="screen absolute inset-0 flex flex-col items-center justify-center bg-[rgba(0,0,8,0.92)] z-10 p-4">
          <h1 className="gameTitle font-mono text-white text-center tracking-[4px] mb-2 drop-shadow-[0_0_30px_#00f0ff] text-5xl md:text-7xl font-black">GALAXY<br />STORM</h1>
          <p className="subtitle text-[#00f0ff88] tracking-[8px] mb-10 text-sm md:text-lg">BEYOND THE VOID</p>
          <button className="btn primary w-64 py-4 mb-2 border-2 border-[#ff3a6e] text-[#ff3a6e] font-mono font-bold hover:bg-[#ff3a6e22] transition-all transform hover:scale-105" onClick={startGame}>
            LAUNCH MISSION
          </button>
          <button className="btn gold w-64 py-4 mb-2 border-2 border-[#ffd700] text-[#ffd700] font-mono font-bold hover:bg-[#ffd70022] transition-all transform hover:scale-105" onClick={openShop}>
            ARMORY
          </button>
          <button className="btn w-64 py-4 border-2 border-[#00f0ff] text-[#00f0ff] font-mono font-bold hover:bg-[#00f0ff22] transition-all transform hover:scale-105" onClick={openHowTo}>
            HOW TO PLAY
          </button>
          <div className="mt-8 text-xs text-gray-700 tracking-widest">
            BEST SCORE: <span className="text-[#ffd700]">{bestScore.toLocaleString()}</span>
          </div>
        </div>
      )}

      {/* How To Play */}
      {state === 'howto' && (
        <div className="screen absolute inset-0 flex flex-col items-center justify-center bg-[rgba(0,0,8,0.95)] z-10 p-4">
          <h1 className="text-3xl font-mono text-white mb-8">HOW TO PLAY</h1>
          <div className="max-w-md text-center space-y-4 text-gray-300 font-sans mb-10">
            <p>🖱 <span className="text-[#00f0ff]">MOUSE / TOUCH</span> — Move ship</p>
            <p>🚀 <span className="text-[#00f0ff]">AUTO</span> — Ship fires automatically</p>
            <p>💊 <span className="text-[#ffd700]">POWER-UPS</span> — Collect for upgrades</p>
            <p>🔥 <span className="text-[#ff8800]">COMBO</span> — Kill streak multiplier</p>
          </div>
          <button className="btn w-40 py-3 border-2 border-[#00f0ff] text-[#00f0ff] font-mono font-bold" onClick={goBackToMenu}>
            BACK
          </button>
        </div>
      )}

      {/* Shop / Armory */}
      {state === 'shop' && (
        <div className="screen absolute inset-0 flex flex-col items-center justify-center bg-[rgba(0,0,8,0.95)] z-10 p-4">
          <h1 className="text-4xl font-mono text-white mb-2">ARMORY</h1>
          <p className="text-[#ffd700] font-mono mb-6">COINS: {totalCoins}</p>
          <div className="grid grid-cols-2 gap-4 w-full max-w-lg mb-8 overflow-y-auto max-h-[60vh] p-2">
            {SHOP_ITEMS.map(item => {
              const itemOwned = ownedItems.includes(item.id);
              return (
                <div key={item.id} className={`p-4 border border-[#00f0ff44] bg-[#00f0ff08] rounded cursor-pointer hover:border-[#00f0ff] transition-all ${itemOwned ? 'opacity-60 grayscale' : ''}`}
                     onClick={() => !itemOwned && buyItem(item)}>
                  <h3 className="font-mono text-sm text-[#00f0ff]">{item.name}</h3>
                  <p className="text-[10px] text-gray-500 mb-2">{item.desc}</p>
                  <div className="text-xs font-bold text-[#ffd700]">{itemOwned ? 'OWNED' : `⬡ ${item.price}`}</div>
                </div>
              );
            })}
          </div>
          <button className="btn w-40 py-3 border-2 border-[#00f0ff] text-[#00f0ff] font-mono font-bold" onClick={goBackToMenu}>
            BACK
          </button>
        </div>
      )}

      {/* Pause Menu */}
      {paused && (
        <div className="screen absolute inset-0 flex flex-col items-center justify-center bg-[rgba(0,0,8,0.85)] z-20">
          <h2 className="text-4xl font-mono text-[#00f0ff] mb-10">PAUSED</h2>
          <button className="btn primary w-56 py-4 mb-4 border-2 border-[#ff3a6e] text-[#ff3a6e]" onClick={() => setPaused(false)}>RESUME</button>
          <button className="btn w-56 py-4 border-2 border-[#00f0ff] text-[#00f0ff]" onClick={goBackToMenu}>QUIT</button>
        </div>
      )}

      {/* Game Over */}
      {state === 'gameover' && (
        <div className="screen absolute inset-0 flex flex-col items-center justify-center bg-[rgba(10,0,0,0.95)] z-30 p-4">
          <h1 className="text-6xl font-mono text-[#ff3a6e] mb-4 drop-shadow-[0_0_30px_#ff3a6e]">GAME OVER</h1>
          <div className="text-5xl text-white font-mono mb-8">{score.toLocaleString()}</div>
          <div className="flex gap-8 mb-10 text-gray-400 font-sans uppercase tracking-widest">
            <div>WAVE <span className="text-[#00f0ff]">{level}</span></div>
            <div>COINS <span className="text-[#ffd700]">{coins}</span></div>
          </div>
          {score >= bestScore && score > 0 && <p className="text-[#ffd700] font-mono animate-pulse mb-6">★ NEW RECORD ★</p>}
          <button className="btn primary w-64 py-4 mb-4 border-2 border-[#ff3a6e] text-[#ff3a6e]" onClick={startGame}>RETRY</button>
          <button className="btn w-64 py-4 border-2 border-[#00f0ff] text-[#00f0ff]" onClick={goBackToMenu}>MENU</button>
        </div>
      )}

      {/* HUD */}
      {state === 'playing' && (
        <div className="hud absolute inset-0 pointer-events-none p-4 flex flex-col justify-between">
          
          <AnimatePresence>
            {showWaveText && (
              <div className="absolute inset-0 flex items-center justify-center z-40 pointer-events-none">
                <motion.div 
                  initial={{ opacity: 0, scale: 0.5, letterSpacing: '1em' }}
                  animate={{ opacity: 1, scale: 1, letterSpacing: '0.2em' }}
                  exit={{ opacity: 0, scale: 1.5 }}
                  className={`text-6xl font-black text-white drop-shadow-[0_0_20px_#ff0055] italic uppercase text-center px-4`}
                >
                  {waveText}
                </motion.div>
              </div>
            )}

            {bossHp > 0 && gameData.current.boss && (
              <div className="absolute top-28 left-1/2 -translate-x-1/2 w-full max-w-xl px-4 z-50">
                <motion.div 
                  initial={{ opacity: 0, y: -20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-black/60 border border-[#ff0055]/40 rounded-sm overflow-hidden backdrop-blur-md"
                >
                  <div className="bg-[#ff0055]/20 px-2 py-0.5 text-[9px] text-[#ff0055] font-mono uppercase tracking-[0.3em] font-bold">
                    Boss Integrity
                  </div>
                  <div className="h-4 w-full bg-[#100] relative">
                    <motion.div 
                      className="h-full bg-gradient-to-r from-[#ff0055] to-[#ff4488]"
                      style={{ width: `${(bossHp / bossMaxHp) * 100}%` }}
                    />
                    <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-white/80">
                      {Math.max(0, Math.round((bossHp / bossMaxHp) * 100))}%
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          <div className="flex justify-between items-start">
            <div className="p-3 bg-black/60 border border-[#00f0ff33] rounded backdrop-blur-md shadow-[0_0_15px_rgba(0,240,255,0.1)]">
              <div className="text-[10px] text-[#00f0ffaa] mb-1 font-mono tracking-wider">HULL & SHIELD</div>
              <div className="w-44 h-3 bg-[#200] border border-[#ff3a6e61] rounded-sm overflow-hidden relative">
                <div className="h-full bg-gradient-to-r from-[#ff3a6e] to-[#ff6b9e] transition-all duration-300 shadow-[0_0_10px_#ff3a6e]" style={{ width: `${(hp / maxHp) * 100}%` }}></div>
              </div>
              <div className="w-44 h-2 bg-[#010a15] border border-[#00f0ff44] rounded-sm mt-1 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-[#00f0ff] to-[#0080ff] transition-all duration-300 shadow-[0_0_10px_#00f0ff]" style={{ width: `${shield}%` }}></div>
              </div>
            </div>

            <div className="text-center p-3 bg-black/60 border border-[#00f0ff33] rounded backdrop-blur-md shadow-[0_0_15px_rgba(0,240,255,0.1)] min-w-[140px]">
              <div className="text-[10px] text-[#00f0ffaa] font-mono tracking-wider">SCORE</div>
              <div className="text-3xl font-mono text-white drop-shadow-[0_0_8px_#fff]">{score.toLocaleString()}</div>
              {combo > 1 && <div className="text-xs text-[#ffd700] font-bold mt-1 scale-110">x{comboMult} MULTIPLIER</div>}
            </div>

            <div className="p-3 bg-black/60 border border-[#00f0ff33] rounded backdrop-blur-md shadow-[0_0_15px_rgba(0,240,255,0.1)] text-right">
              <div className="text-[10px] text-[#00f0ffaa] font-mono tracking-wider">WAVE</div>
              <div className="text-2xl font-mono text-white">{level}</div>
              <div className="text-xs text-[#ffd700] mt-1 flex items-center justify-end gap-1">
                <span className="text-[10px]">⬡</span>
                <span className="font-mono">{coins}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-between items-end pb-4">
            <div className="p-2 bg-black/40 text-[10px] text-gray-500 rounded">
                WEAPON: <span className="text-[#ff8800] uppercase font-mono">{rapidFire ? 'FAST ' : ''}{currentWeapon}</span>
            </div>
            <button className="pointer-events-auto p-2 text-gray-400 hover:text-white" onClick={() => setPaused(true)}>
              <Pause size={20} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
