# AI Evaluation (Guardian AI)

## Overview

Guardian AI is a self-hosted content moderation service using open-source multilingual models.

## Model Selection (Initial)

- **XLM-RoBERTa-based classifiers** - Multilingual text classification
- **Detoxify multilingual** - Toxicity detection across languages
- **CPU inference** - Start with CPU; GPU only if performance measurements justify it

## Supported Languages

- English
- Hindi
- Hinglish (Hindi-English code-mixed)

## Moderation Levels

| Level | Action |
|-------|--------|
| LOW | Allow content |
| MEDIUM | Flag or warn |
| HIGH | Restrict and escalate for human review |
| CRITICAL | Block or escalate urgently |

## Evaluation Dataset

A labelled evaluation dataset must be created containing:
- English text samples (toxic and non-toxic)
- Hindi text samples (toxic and non-toxic)
- Hinglish text samples (toxic and non-toxic)
- Edge cases and false positive candidates

## Metrics

- **Accuracy:** Overall correct classifications
- **Precision:** True positives / (true positives + false positives)
- **Recall:** True positives / (true positives + false negatives)
- **False Positive Rate:** Safe content incorrectly flagged
- **False Negative Rate:** Toxic content missed

## Testing Requirements

- [ ] Labelled evaluation dataset created (minimum 1,000 samples per language)
- [ ] Accuracy measured for each language
- [ ] Precision and recall measured
- [ ] False positives documented
- [ ] False negatives documented
- [ ] Load testing completed
- [ ] Worker outage testing completed
- [ ] Safety gate passed before Random Chat public release

## Safety Gate

Random Chat public release (Phase 8B) is blocked until Guardian AI:
1. Passes accuracy thresholds (to be defined)
2. Has human review workflow for HIGH/CRITICAL classifications
3. Has appeal mechanism for serious sanctions
4. Passes load testing
5. Passes worker outage testing

## Model Updates

Any model change requires re-evaluation and re-approval before deployment.
