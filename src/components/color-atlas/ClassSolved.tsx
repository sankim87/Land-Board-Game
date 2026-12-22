/** 현황판의 한 줄. 충전 중에는 학급이 맞힌 문제 수를 0부터 보여 주고, 첫 정답이 나올 때까지는 할 일도 함께 적는다. */
export function ClassSolved({ solved, hint }: { solved: number | null; hint?: string }) {
  return (
    <>
      {solved !== null && (
        <p className="atlas-class-solved">
          우리 반이 맞힌 문제 <b>{solved}</b>
        </p>
      )}
      {!solved && <p>{hint}</p>}
    </>
  );
}
