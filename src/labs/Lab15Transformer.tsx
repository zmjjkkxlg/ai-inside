import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import type * as ThreeNS from 'three';
import { LabFrame, useLabReset } from '../components/LabFrame';
import { LabBtn, LabNote, LabSegmented, LabToggle, StatTile } from '../components/lab-kit';
import { makeTextSprite, ThreeStage, type ThreeBuildApi, type ThreeHandle } from '../components/ThreeStage';
import { clamp } from '../lib/math';

const STEPS = [
  { n: '①', short: '词元', title: '输入词元', kicker: 'TOKENS' },
  { n: '②', short: '嵌入', title: '词嵌入 + 位置编码', kicker: 'EMBEDDING' },
  { n: '③', short: 'QKV', title: '投影出 Q、K、V，再分头', kicker: 'PROJECT & SPLIT' },
  { n: '④', short: '注意力', title: '每个头做缩放点积注意力', kicker: 'SELF-ATTENTION' },
  { n: '⑤', short: '拼接', title: '拼接所有头 + 输出投影', kicker: 'CONCAT & MIX' },
  { n: '⑥', short: '残差1', title: '残差连接 + LayerNorm', kicker: 'ADD & NORM' },
  { n: '⑦', short: 'FFN', title: '前馈网络：逐位置加工', kicker: 'FEED-FORWARD' },
  { n: '⑧', short: '残差2', title: '第二次残差 + LayerNorm', kicker: 'ADD & NORM' },
  { n: '⑨', short: '输出', title: '堆叠所有层，预测下一个词', kicker: 'OUTPUT' },
];

const TOKEN_COLORS = ['#ff8a5c', '#ffb347', '#f1cf5a', '#9adf74'];
const LANES = [-0.66, -0.22, 0.22, 0.66];

function formatInt(n: number) {
  return Math.round(n).toLocaleString('en-US');
}

export default function Lab15Transformer() {
  const [layers, setLayers] = useState(2);
  const [heads, setHeads] = useState(4);
  const [dModel, setDModel] = useState(48);
  const [step, setStep] = useState(3);
  const [playing, setPlaying] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);

  const dHead = dModel / heads;
  const dFF = dModel * 4;
  const paramsPerLayer = 12 * dModel * dModel + 4 * dModel;
  const totalParams = paramsPerLayer * layers;

  const reset = () => {
    setLayers(2);
    setHeads(4);
    setDModel(48);
    setStep(3);
    setPlaying(false);
    setAutoRotate(true);
  };
  useLabReset(reset);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setStep((s) => (s + 1) % STEPS.length), 1900);
    return () => clearInterval(id);
  }, [playing]);

  const stepInfo = STEPS[step];
  const activeAttn = step === 2 || step === 3 || step === 4 || step === 5;
  const activeFFN = step === 6 || step === 7;
  const activeRes = step === 5 || step === 7;
  const activeEmbed = step === 1;
  const activeOut = step === 8;

  const shapes =
    step === 0
      ? '[1, 4]  ·  4 个离散词元编号'
      : step === 1
        ? `[1, 4, ${dModel}]  ·  每个词变成 ${dModel} 维向量`
        : step === 2
          ? `Q, K, V：[1, ${heads}, 4, ${dHead}]  ·  ${heads} 个头，每头 ${dHead} 维`
          : step === 3
            ? `注意力权重：[1, ${heads}, 4, 4] → 输出 [1, ${heads}, 4, ${dHead}]`
            : step === 4
              ? `拼接：[1, 4, ${dModel}]  ·  ${heads} × ${dHead} = ${dModel}`
              : step === 5
                ? `[1, 4, ${dModel}]  ·  形状不变，数值更稳`
                : step === 6
                  ? `[1, 4, ${dModel}] → [1, 4, ${dFF}] → [1, 4, ${dModel}]`
                  : step === 7
                    ? `[1, 4, ${dModel}]  ·  送进下一个 Block`
                    : `[1, 4, ${dModel}] → [1, vocab] → 下一个词的概率`;

  const explain = (() => {
    switch (step) {
      case 0:
        return '一句话先被分词器切成 4 个词元，每个词元对应词表里的一个整数编号。模型此时还不知道它们的意思，只知道“有 4 个位置”。';
      case 1:
        return `每个词元编号去查一张巨大的嵌入表，取回一个 ${dModel} 维向量；再加上位置编码，让模型知道谁是第 1 个词、谁是第 4 个词。现在每个词都有了自己的“数字身份证”。`;
      case 2:
        return `同一组词向量分别乘三个权重矩阵，得到 Query（我在找什么）、Key（我有什么标签）、Value（我能提供什么内容）。然后把 ${dModel} 维拆成 ${heads} 个头，每个头 ${dHead} 维，各自去关注不同的关系。`;
      case 3:
        return `在每个头里，用 Q 和所有 K 做点积并除以 √${dHead}，过 softmax 变成权重，再对 V 加权求和。每个词都会重新“看一遍”整句话，把相关的信息混进自己的表示里。4 个词两两计算，所以计算量随词数平方增长。`;
      case 4:
        return `把 ${heads} 个头的输出（每个 ${dHead} 维）首尾拼接回 ${dModel} 维，再乘一个输出权重矩阵 W_O，把不同头看到的信息融合成一份统一的表示。`;
      case 5:
        return `把注意力的输出直接加回原来的输入（残差连接），再做 LayerNorm 把每个词的 ${dModel} 个数值标准化。残差负责让信号和梯度畅通无阻，LayerNorm 负责稳住数值尺度。`;
      case 6:
        return `对每个位置独立地做同一个两层小网络：先升维到 ${dFF} 维（4 倍宽），经过激活函数，再压回 ${dModel} 维。注意力负责“在词之间搬运信息”，FFN 负责“在单个词内部消化信息”，它占了每层约三分之二的参数。`;
      case 7:
        return '把 FFN 的结果再加回主路，再过一次 LayerNorm。到这里，一个完整的 Transformer Block 就结束了——剩下的就是把它复制很多层。';
      default:
        return `你搭的这个模型一共有 ${layers} 层 Block（真实大模型常有 32～100 多层），最后一层的输出乘上词表投影矩阵，softmax 成概率：每个候选词都得到一个分数，模型按概率挑出下一个词。`;
    }
  })();

  const build = ({ THREE: T, root }: ThreeBuildApi): ThreeHandle => {
    const pulseSlabs: { mesh: ThreeNS.Mesh; mat: ThreeNS.MeshStandardMaterial; phase: number; base: number }[] = [];
    const pulseArcs: { mat: ThreeNS.MeshBasicMaterial; base: number }[] = [];

    // lights
    root.add(new T.AmbientLight(0xffffff, 0.85));
    const dl = new T.DirectionalLight(0xffffff, 2.2);
    dl.position.set(4, 9, 8);
    root.add(dl);
    const pWarm = new T.PointLight(0xff8a5c, 40, 24, 2);
    pWarm.position.set(-4, 3, 5);
    root.add(pWarm);
    const pCool = new T.PointLight(0x5b8bff, 40, 24, 2);
    pCool.position.set(4, 2, 4);
    root.add(pCool);

    // floor grid
    const grid = new T.GridHelper(18, 36, 0x35435f, 0x1b2638);
    grid.position.y = -1.08;
    const gm = grid.material as ThreeNS.Material;
    gm.transparent = true;
    gm.opacity = 0.38;
    root.add(grid);

    // lane lines
    LANES.forEach((z, i) => {
      const g = new T.BufferGeometry().setFromPoints([new T.Vector3(-5.85, 0.18, z), new T.Vector3(4.55, 0.18, z)]);
      root.add(new T.Line(g, new T.LineBasicMaterial({ color: new T.Color(TOKEN_COLORS[i]), transparent: true, opacity: 0.24 })));
    });

    // input token cubes
    LANES.forEach((z, i) => {
      const m = new T.Mesh(
        new T.BoxGeometry(0.34, 0.34, 0.34),
        new T.MeshStandardMaterial({
          color: new T.Color(TOKEN_COLORS[i]),
          emissive: new T.Color(TOKEN_COLORS[i]),
          emissiveIntensity: 1.2,
          roughness: 0.35,
          metalness: 0.3,
        }),
      );
      m.position.set(-5.35, 0.18, z);
      root.add(m);
    });
    // helper slab
    const slabGeo = new T.BoxGeometry(0.54, 1.35, 1.86);
    const edgeGeo = new T.EdgesGeometry(slabGeo);
    const addSlab = (x: number, color: string, active: boolean, phase: number) => {
      const col = new T.Color(color);
      const mat = new T.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: active ? 1.35 : 0.22,
        transparent: true,
        opacity: active ? 0.95 : 0.44,
        roughness: 0.28,
        metalness: 0.35,
      });
      const mesh = new T.Mesh(slabGeo, mat);
      mesh.position.set(x, 0.18, 0);
      root.add(mesh);
      const edges = new T.LineSegments(
        edgeGeo,
        new T.LineBasicMaterial({ color: new T.Color('#ffffff'), transparent: true, opacity: active ? 0.55 : 0.14 }),
      );
      edges.position.copy(mesh.position);
      root.add(edges);
      if (active) pulseSlabs.push({ mesh, mat, phase, base: 1.35 });
    };

    // embedding slab
    addSlab(-4.25, '#ffb347', activeEmbed, 0);
    const embLabel = makeTextSprite('嵌入 + 位置', {
      color: activeEmbed ? '#ffe9bd' : '#cfd4dd',
      bg: activeEmbed ? 'rgba(255,179,71,0.22)' : 'rgba(10,15,24,0.82)',
      border: activeEmbed ? 'rgba(255,196,110,0.85)' : 'rgba(243,240,230,0.18)',
      worldHeight: 0.046,
      fontSize: 38,
      padX: 15,
      padY: 9,
    });
    embLabel.position.set(-4.25, 1.68, 0);
    root.add(embLabel);

    // transformer blocks
    const xs: number[] = [];
    for (let i = 0; i < layers; i++) {
      xs.push(layers === 1 ? 0.1 : -2.65 + (i / (layers - 1)) * 6.0);
    }

    xs.forEach((bx, i) => {
      // attention slab
      addSlab(bx - 0.34, '#4f7dff', activeAttn, i * 1.7);
      // ffn slab
      addSlab(bx + 0.34, '#20b8a0', activeFFN, i * 1.7 + 0.8);

      // residual arc over block
      const curve = new T.QuadraticBezierCurve3(
        new T.Vector3(bx - 0.68, 0.62, 0),
        new T.Vector3(bx, 1.82, 0),
        new T.Vector3(bx + 0.68, 0.62, 0),
      );
      const tube = new T.Mesh(
        new T.TubeGeometry(curve, 26, 0.026, 6),
        new T.MeshBasicMaterial({ color: new T.Color('#ffd166'), transparent: true, opacity: activeRes ? 0.95 : 0.22 }),
      );
      root.add(tube);
      if (activeRes) pulseArcs.push({ mat: tube.material as ThreeNS.MeshBasicMaterial, base: 0.95 });

      const label = makeTextSprite(`Block ${i + 1}`, {
        color: '#d9e0ea',
        bg: 'rgba(10,15,24,0.82)',
        border: 'rgba(243,240,230,0.18)',
        worldHeight: 0.044,
        fontSize: 36,
        padX: 13,
        padY: 8,
        mono: true,
      });
      label.position.set(bx, 1.98, 0);
      root.add(label);
    });

    // output bars
    const barHeights = [1.22, 0.76, 0.47, 0.3, 0.18];
    const barColors = ['#ff7a4d', '#ffb347', '#f1cf5a', '#9adf74', '#5b8bff'];
    const outX = xs[xs.length - 1] + 1.35;
    barHeights.forEach((h, i) => {
      const mat = new T.MeshStandardMaterial({
        color: new T.Color(barColors[i]),
        emissive: new T.Color(barColors[i]),
        emissiveIntensity: activeOut ? 1.5 : 0.25,
        transparent: true,
        opacity: activeOut ? 0.95 : 0.38,
        roughness: 0.35,
        metalness: 0.25,
      });
      const bar = new T.Mesh(new T.BoxGeometry(0.24, 1, 0.24), mat);
      bar.scale.y = h;
      bar.position.set(outX, -0.8 + h / 2, -0.8 + i * 0.4);
      root.add(bar);
    });
    const outLabel = makeTextSprite('下一词的概率', {
      color: activeOut ? '#e9ffd4' : '#cfd4dd',
      bg: activeOut ? 'rgba(196,242,107,0.16)' : 'rgba(10,15,24,0.82)',
      border: activeOut ? 'rgba(196,242,107,0.8)' : 'rgba(243,240,230,0.18)',
      worldHeight: 0.046,
      fontSize: 38,
      padX: 15,
      padY: 9,
    });
    outLabel.position.set(outX, 1.66, 0);
    root.add(outLabel);

    // flowing signal pulses along lanes
    const pulseCount = 10;
    const pulseGeo = new T.SphereGeometry(0.075, 12, 8);
    const pulses: ThreeNS.Mesh[] = [];
    for (let i = 0; i < pulseCount; i++) {
      const m = new T.Mesh(
        pulseGeo,
        new T.MeshBasicMaterial({ color: new T.Color(i % 2 === 0 ? '#ffffff' : '#b9fff2'), transparent: true, opacity: 0.92 }),
      );
      root.add(m);
      pulses.push(m);
    }

    return {
      tick(t: number) {
        pulses.forEach((m, i) => {
          const u = (t * 0.3 + i / pulseCount) % 1;
          m.position.set(-5.55 + u * 10.1, 0.24, LANES[i % 4]);
        });
        pulseSlabs.forEach((p) => {
          const s = 1 + 0.028 * Math.sin(t * 3.6 + p.phase);
          p.mesh.scale.y = s;
          p.mat.emissiveIntensity = p.base + 0.3 * Math.sin(t * 3.6 + p.phase);
        });
        pulseArcs.forEach((a, i) => {
          a.mat.opacity = 0.72 + 0.26 * Math.sin(t * 4 + i);
        });
      },
    };
  };

  const paramNote = `${formatInt(paramsPerLayer)} 个参数 / 层（注意力 4d² + FFN 8d² + 归一化 4d）`;

  return (
    <LabFrame
      title="Transformer 总装台"
      hint="拖动旋转这台 3D “语言流水线”，点上方步骤或按自动播放：4 个词元会依次穿过嵌入、注意力、残差、FFN，最后变成下一个词的概率。"
    >
      <div className="lab-layout">
        <div className="lab-stage">
          <div className="tf-steps" role="tablist" aria-label="Transformer 前向步骤">
            {STEPS.map((s, i) => (
              <button
                type="button"
                key={s.title}
                className={`bp-step ${step === i ? 'is-current' : ''} ${step > i ? 'is-past' : ''}`}
                onClick={() => { setPlaying(false); setStep(i); }}
                title={s.title}
              >
                <span>{s.n}</span>
                <b>{s.short}</b>
              </button>
            ))}
          </div>

          <div className="canvas-box tf-box" style={{ height: 440, background: 'radial-gradient(ellipse 70% 65% at 50% 35%, #142034, #080c13 74%)' }}>
            <div className="tf-inner">
              <ThreeStage
                build={build}
                deps={[layers, heads, dModel, step]}
                cameraPos={[0.3, 2.9, 11.6]}
                target={[0, 0.3, 0]}
                fov={38}
                orbit
                autoRotate={autoRotate}
                autoRotateSpeed={0.35}
                minDistance={8}
                maxDistance={22}
                ariaLabel="三维 Transformer 流水线，展示词元流经嵌入、注意力与 FFN 的过程"
              />
            </div>
            <div className="tf-hud">
              <span>蓝色 = 自注意力</span>
              <span>绿色 = 前馈网络 FFN</span>
              <span>金色弧线 = 残差高速路</span>
            </div>
          </div>

          <div className="tf-explain">
            <div className="tf-explain-head">
              <span className="bp-n-badge">
                {stepInfo.n} {stepInfo.kicker}
              </span>
              <b>{stepInfo.title}</b>
              <code>{shapes}</code>
            </div>
            <p>{explain}</p>
          </div>

          <div className="btn-row">
            <LabBtn onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)); }} disabled={step === 0}>
              <ChevronLeft size={14} /> 上一步
            </LabBtn>
            <LabBtn variant="primary" onClick={() => { setPlaying(false); setStep((s) => Math.min(STEPS.length - 1, s + 1)); }} disabled={step === STEPS.length - 1}>
              <ChevronRight size={14} /> 下一步
            </LabBtn>
            <LabBtn active={playing} onClick={() => setPlaying((p) => !p)}>
              {playing ? <Pause size={14} /> : <Play size={14} />}
              {playing ? '暂停自动播放' : '自动播放全流程'}
            </LabBtn>
            <LabBtn onClick={() => { setPlaying(false); setStep(0); }}>
              <RotateCcw size={13} /> 从输入开始
            </LabBtn>
          </div>
        </div>

        <div className="lab-side">
          <div className="ctl-group">
            <div className="ctl-group-title">搭一台你自己的 Transformer</div>
            <LabSegmented
              label="Block 层数（真实模型是 32～100+ 层）"
              compact
              options={[
                { value: '1', label: '1 层' },
                { value: '2', label: '2 层' },
                { value: '3', label: '3 层' },
                { value: '4', label: '4 层' },
              ]}
              value={String(layers)}
              onChange={(v) => setLayers(Number(v))}
            />
            <LabSegmented
              label="注意力头数 heads"
              compact
              options={['2', '3', '4', '6', '8'].map((v) => ({ value: v, label: `${v} 头` }))}
              value={String(heads)}
              onChange={(v) => setHeads(Number(v))}
            />
            <LabSegmented
              label="模型宽度 d_model"
              compact
              options={[
                { value: '24', label: '24' },
                { value: '48', label: '48' },
                { value: '96', label: '96' },
              ]}
              value={String(dModel)}
              onChange={(v) => setDModel(Number(v))}
            />
            <LabToggle label="视角缓慢自动旋转" checked={autoRotate} onChange={setAutoRotate} />
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">实时尺寸与参数量</div>
            <div className="stat-grid">
              <StatTile label="每个头的维度 d_head" value={dHead} sub={`${dModel} ÷ ${heads}`} />
              <StatTile label="FFN 中间维度" value={dFF} sub="4 × d_model" />
              <StatTile label="每层参数量" value={formatInt(paramsPerLayer)} sub="12d² + 4d" accent />
              <StatTile label="堆叠总参数量" value={formatInt(totalParams)} sub={`${layers} 层合计（不含词表）`} />
            </div>
            <LabNote>
              <b>{paramNote}。</b>当 d = 48、4 层时只有约 {formatInt(totalParams)} 个参数；一个 7B 模型只是把这个数放大了几十万倍，结构仍然是眼前这些积木。
            </LabNote>
          </div>

          <div className="ctl-group">
            <div className="ctl-group-title">Transformer 的四大机关</div>
            <div className="tf-parts">
              <div>
                <i style={{ background: '#4f7dff' }} />
                <span><b>自注意力</b>：让词与词之间直接交换信息</span>
              </div>
              <div>
                <i style={{ background: '#ffd166' }} />
                <span><b>残差连接</b>：信号与梯度的高速公路</span>
              </div>
              <div>
                <i style={{ background: '#63d7c7' }} />
                <span><b>LayerNorm</b>：每层重新校准数值尺度</span>
              </div>
              <div>
                <i style={{ background: '#20b8a0' }} />
                <span><b>FFN</b>：逐位置的非线性加工与记忆</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
