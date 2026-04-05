import crypto from 'crypto';

export const sha256 = (value) =>
  crypto.createHash('sha256').update(value).digest('hex');

export const buildVoteBlockHash = ({
  electionId,
  blockIndex,
  prevHash,
  ballotId,
  candidateId,
  castAtIso,
}) => {
  const material = [
    electionId,
    String(blockIndex),
    prevHash,
    ballotId,
    candidateId,
    castAtIso,
  ].join('|');
  return sha256(material);
};
